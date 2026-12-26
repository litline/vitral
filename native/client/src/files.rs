use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

/// The same as in the browsers: what was left halfway can go on for a week
const WEEK: u64 = 7 * 24 * 60 * 60;
/// What is asked for to know what a file says about itself. Some libraries read songs whole
const LONGEST_READ: u64 = 64 << 20;
/// Of a folder inside another. Deeper is a mistake of somebody
const DEEPEST: usize = 64;

/// Names that Windows keeps for itself, with any extension
const RESERVED: [&str; 22] = [
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9", "lpt1", "lpt2",
    "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

/// A file that the user has chosen. The page only knows this: neither where it is, nor how to ask for another one
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Picked {
    pub id: String,
    pub name: String,
    /// Folders where it was, from the one that was chosen: `Fotos/Roma`
    pub path: String,
    pub size: u64,
    /// Milliseconds
    pub modified: u64,
    #[serde(rename = "type")]
    pub kind: String,
}

/// Where a download is being saved
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Target {
    /// With another name until it is whole
    partial: PathBuf,
    name: String,
    at: u64,
}

#[derive(Clone, Deserialize, Serialize)]
struct Root {
    path: PathBuf,
    at: u64,
}

/// What another visit has to find
#[derive(Default, Deserialize, Serialize)]
struct Memory {
    roots: HashMap<String, Root>,
    targets: HashMap<String, Target>,
}

#[derive(Default)]
struct State {
    memory: Memory,
    /// Only while the program is open
    picked: HashMap<String, PathBuf>,
    finished: HashMap<String, PathBuf>,
    last: u64,
}

/// What the page can touch in this device: what the user chose, and what it downloads. Nothing else
pub struct Files {
    memory: PathBuf,
    downloads: PathBuf,
    state: Mutex<State>,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_secs())
}

fn missing(what: &str) -> io::Error {
    io::Error::new(io::ErrorKind::NotFound, format!("{what} is not there"))
}

impl Files {
    /// `memory` is a file of ours, and `downloads` the folder of the user
    pub fn new(memory: PathBuf, downloads: PathBuf) -> Self {
        let mut kept: Memory = fs::read(&memory)
            .ok()
            .and_then(|text| serde_json::from_slice(&text).ok())
            .unwrap_or_default();
        let oldest = now().saturating_sub(WEEK);

        kept.roots.retain(|_, root| root.at > oldest);
        kept.targets.retain(|_, target| {
            let fresh = target.at > oldest;

            if !fresh {
                let _ = fs::remove_file(&target.partial);
            }

            fresh && target.partial.exists()
        });

        Self {
            memory,
            downloads,
            state: Mutex::new(State {
                memory: kept,
                ..State::default()
            }),
        }
    }

    /// The user has chosen them. Returns what to remember them with, and every file they have
    pub fn pick(&self, paths: Vec<PathBuf>) -> io::Result<(Vec<String>, Vec<Picked>)> {
        let ids: Vec<String> = {
            let mut state = self.state();
            let ids = paths.iter().map(|_| state.next("r")).collect::<Vec<_>>();

            for (id, path) in ids.iter().zip(&paths) {
                state.memory.roots.insert(
                    id.clone(),
                    Root {
                        path: path.clone(),
                        at: now(),
                    },
                );
            }

            self.save(&state)?;

            ids
        };

        Ok((ids, self.list(&paths)))
    }

    /// The files of what was chosen in another visit, as they are now
    pub fn open_again(&self, ids: &[String]) -> Vec<Picked> {
        let paths: Vec<PathBuf> = {
            let state = self.state();
            ids.iter()
                .filter_map(|id| state.memory.roots.get(id))
                .map(|root| root.path.clone())
                .collect()
        };

        self.list(&paths)
    }

    pub fn path(&self, id: &str) -> io::Result<PathBuf> {
        self.state().picked.get(id).cloned().ok_or_else(|| missing("The file"))
    }

    /// Fewer bytes when the file ends before
    pub fn read(&self, id: &str, offset: u64, length: u64) -> io::Result<Vec<u8>> {
        let mut file = File::open(self.path(id)?)?;
        let mut data = vec![];

        file.seek(SeekFrom::Start(offset))?;
        file.take(length.min(LONGEST_READ)).read_to_end(&mut data)?;

        Ok(data)
    }

    /// A place for a download, next to where it will be
    pub fn create(&self, name: &str) -> io::Result<String> {
        let mut state = self.state();
        let id = state.next("d");
        let name = safe_name(name);
        let partial = self.downloads.join(format!(".{id}.vitral-part"));

        fs::create_dir_all(&self.downloads)?;
        File::create_new(&partial)?;
        state.memory.targets.insert(
            id.clone(),
            Target {
                partial,
                name,
                at: now(),
            },
        );
        self.save(&state)?;

        Ok(id)
    }

    /// Where it is being saved. It fails when it was deleted
    pub fn target(&self, id: &str) -> io::Result<PathBuf> {
        let state = self.state();
        let target = state.memory.targets.get(id).filter(|target| target.partial.exists());

        target
            .map(|target| target.partial.clone())
            .ok_or_else(|| missing("The download"))
    }

    /// It is whole. Returns the name it has, which is another one if there was already one like it
    pub fn finish(&self, id: &str, size: u64) -> io::Result<String> {
        let mut state = self.state();
        let Target { partial, name, .. } = state
            .memory
            .targets
            .get(id)
            .cloned()
            .ok_or_else(|| missing("The download"))?;

        if fs::metadata(&partial)?.len() != size {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "It is not whole"));
        }

        mark(&partial);
        let place = put_in_place(&partial, &self.downloads, &name)?;
        let name = place.file_name().unwrap_or_default().to_string_lossy().into_owned();

        state.memory.targets.remove(id);
        state.finished.insert(id.to_owned(), place);
        self.save(&state)?;

        Ok(name)
    }

    /// Where a download that has finished is
    pub fn finished(&self, id: &str) -> io::Result<PathBuf> {
        self.state()
            .finished
            .get(id)
            .cloned()
            .ok_or_else(|| missing("The download"))
    }

    pub fn discard(&self, id: &str) -> io::Result<()> {
        let mut state = self.state();

        if let Some(target) = state.memory.targets.remove(id) {
            let _ = fs::remove_file(target.partial);
            self.save(&state)?;
        }

        Ok(())
    }

    /// Deletes the downloads and forgets what was chosen, except what is still of use
    pub fn clean(&self, keep: &[String]) -> io::Result<()> {
        let mut state = self.state();

        state.memory.roots.retain(|id, _| keep.contains(id));
        state.memory.targets.retain(|id, target| {
            let useful = keep.contains(id);

            if !useful {
                let _ = fs::remove_file(&target.partial);
            }

            useful
        });

        self.save(&state)
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    fn list(&self, paths: &[PathBuf]) -> Vec<Picked> {
        let mut found = vec![];

        for path in paths {
            walk(path, "", 0, &mut found);
        }

        let mut state = self.state();

        found
            .into_iter()
            .map(|(place, mut picked)| {
                picked.id = state.next("f");
                state.picked.insert(picked.id.clone(), place);

                picked
            })
            .collect()
    }

    /// Whole or not at all: a power cut can not leave it halfway
    fn save(&self, state: &State) -> io::Result<()> {
        let new = self.memory.with_extension("new");

        if let Some(folder) = self.memory.parent() {
            fs::create_dir_all(folder)?;
        }

        fs::write(&new, serde_json::to_vec(&state.memory)?)?;
        fs::rename(new, &self.memory)
    }
}

impl State {
    /// Different also from the ones of other visits
    fn next(&mut self, kind: &str) -> String {
        self.last += 1;
        let nanoseconds = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |time| time.as_nanos());

        format!("{kind}{nanoseconds:x}-{}", self.last)
    }
}

/// One that can not be read does not stop the rest. Links are not followed: they can go anywhere, also in circles
fn walk(path: &Path, inside: &str, depth: usize, found: &mut Vec<(PathBuf, Picked)>) {
    let (Ok(facts), Some(name)) = (fs::symlink_metadata(path), path.file_name()) else {
        return;
    };
    let name = name.to_string_lossy().into_owned();

    if facts.is_file() {
        let modified = facts
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok());
        let kind = mime_guess::from_path(path).first_raw().unwrap_or_default().to_owned();

        found.push((
            path.to_owned(),
            Picked {
                id: String::new(),
                name,
                path: inside.to_owned(),
                size: facts.len(),
                modified: modified.map_or(0, |time| time.as_millis() as u64),
                kind,
            },
        ));
    } else if facts.is_dir() && depth < DEEPEST {
        let inside = if inside.is_empty() {
            name
        } else {
            format!("{inside}/{name}")
        };
        let mut children: Vec<PathBuf> = fs::read_dir(path)
            .into_iter()
            .flatten()
            .flatten()
            .map(|one| one.path())
            .collect();

        children.sort();
        for child in children {
            walk(&child, &inside, depth + 1, found);
        }
    }
}

/// The name comes from outside: it can not choose the folder, nor be one that the system does not take
fn safe_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|letter| {
            if letter.is_control() || r#"/\:*?"<>|"#.contains(letter) {
                '_'
            } else {
                letter
            }
        })
        .collect();
    let clean = clean.trim().trim_end_matches(['.', ' ']).trim_start_matches('.');
    let stem = clean.split('.').next().unwrap_or_default().to_lowercase();

    if clean.is_empty() {
        "vitral".to_owned()
    } else if RESERVED.contains(&stem.as_str()) {
        format!("_{clean}")
    } else {
        shorten(clean)
    }
}

/// Systems take 255 bytes. The extension stays
fn shorten(name: &str) -> String {
    const MOST: usize = 200;
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if extension.len() <= 16 => (stem, format!(".{extension}")),
        _ => (name, String::new()),
    };
    let mut end = stem.len().min(MOST);

    while !stem.is_char_boundary(end) {
        end -= 1;
    }

    format!("{}{extension}", &stem[..end])
}

/// Never over another file
fn put_in_place(partial: &Path, folder: &Path, name: &str) -> io::Result<PathBuf> {
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem, format!(".{extension}")),
        _ => (name, String::new()),
    };

    for number in 0..10_000 {
        let place = folder.join(if number == 0 {
            name.to_owned()
        } else {
            format!("{stem} ({number}){extension}")
        });

        // Creating it is what makes sure that nobody else takes that name
        match File::create_new(&place) {
            Ok(_) => {
                return fs::rename(partial, &place).map(|()| place.clone()).inspect_err(|_| {
                    let _ = fs::remove_file(&place);
                });
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }

    Err(io::Error::new(io::ErrorKind::AlreadyExists, "Too many with that name"))
}

/// Windows warns before opening what comes from Internet, as with the downloads of a browser
#[cfg(windows)]
fn mark(path: &Path) {
    let mut stream = path.as_os_str().to_owned();
    stream.push(":Zone.Identifier");
    let _ = fs::write(stream, "[ZoneTransfer]\r\nZoneId=3\r\n");
}

#[cfg(not(windows))]
fn mark(_: &Path) {}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene() -> (tempfile::TempDir, Files) {
        let folder = tempfile::tempdir().unwrap();
        let files = open(folder.path());

        (folder, files)
    }

    fn open(folder: &Path) -> Files {
        Files::new(folder.join("ours/files.json"), folder.join("Downloads"))
    }

    #[test]
    fn a_folder_with_its_files() {
        let (folder, files) = scene();
        let trip = folder.path().join("Trip");
        fs::create_dir_all(trip.join("Rome")).unwrap();
        fs::write(trip.join("a.JPG"), "photo").unwrap();
        fs::write(trip.join("Rome/b"), "").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&trip, trip.join("Rome/circle")).unwrap();

        let (roots, picked) = files.pick(vec![trip.clone()]).unwrap();
        let facts: Vec<_> = picked
            .iter()
            .map(|one| (&*one.path, &*one.name, one.size, &*one.kind))
            .collect();

        assert_eq!(facts, [("Trip/Rome", "b", 0, ""), ("Trip", "a.JPG", 5, "image/jpeg")]);
        assert_eq!(files.read(&picked[1].id, 1, 100).unwrap(), b"hoto");
        assert!(files.read("/etc/hostname", 0, 1).is_err());

        // Another visit, with other ids
        let later = open(folder.path());
        assert!(later.path(&picked[1].id).is_err());
        assert_eq!(later.open_again(&roots).len(), 2);
        assert!(later.open_again(&["r0".into()]).is_empty());
        later.clean(&[]).unwrap();
        assert!(open(folder.path()).open_again(&roots).is_empty());
        assert!(trip.join("a.JPG").exists());
    }

    #[test]
    fn a_download_until_it_is_whole() {
        let (folder, files) = scene();
        let save = |files: &Files| {
            let id = files.create("../a.txt").unwrap();
            fs::write(files.target(&id).unwrap(), "hello").unwrap();

            id
        };
        let id = save(&files);

        assert!(files.finish(&id, 6).is_err());
        assert_eq!(files.finish(&id, 5).unwrap(), "_a.txt");
        assert_eq!(files.finished(&id).unwrap(), folder.path().join("Downloads/_a.txt"));
        assert!(files.target(&id).is_err());
        assert_eq!(files.finish(&save(&files), 5).unwrap(), "_a (1).txt");

        let [kept, lost, left] = [save(&files), save(&files), save(&files)];
        files.discard(&lost).unwrap();
        let later = open(folder.path());
        assert!(later.target(&lost).is_err());
        later.clean(std::slice::from_ref(&kept)).unwrap();
        assert!(later.target(&kept).is_ok());
        assert!(later.target(&left).is_err());
        assert_eq!(fs::read_dir(folder.path().join("Downloads")).unwrap().count(), 3);
    }

    #[test]
    fn names_that_come_from_outside() {
        let names = [
            "../../x",
            "a:b.txt",
            "NUL.txt",
            "...",
            "",
            "ñ .",
            ".bashrc",
            "a\u{0}\nb",
        ]
        .map(safe_name);

        assert_eq!(
            names,
            [
                "_.._x", "a_b.txt", "_NUL.txt", "vitral", "vitral", "ñ", "bashrc", "a__b"
            ]
        );
        let long = safe_name(&format!("{}.jpeg", "ñ".repeat(300)));
        assert!(long.len() <= 220 && long.ends_with("ñ.jpeg"));
    }
}
