use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use crate::files::{Device, Picked};

/// Of a folder inside another. Deeper is a mistake of somebody
const DEEPEST: usize = 64;

/// The files of a computer
pub struct Disk {
    downloads: PathBuf,
}

impl Disk {
    /// `downloads` is the folder of the user
    pub fn new(downloads: PathBuf) -> Self {
        Self { downloads }
    }
}

impl Device for Disk {
    fn list(&self, roots: &[PathBuf]) -> Vec<(PathBuf, Picked)> {
        let mut found = vec![];

        for root in roots {
            walk(root, "", 0, &mut found);
        }

        found
    }

    fn read(&self, place: &Path) -> io::Result<File> {
        File::open(place)
    }

    /// Next to where it will be, with another name
    fn create(&self, id: &str, _: &str) -> io::Result<PathBuf> {
        let place = self.downloads.join(format!(".{id}.vitral-part"));

        fs::create_dir_all(&self.downloads)?;
        File::create_new(&place)?;

        Ok(place)
    }

    fn write(&self, place: &Path) -> io::Result<File> {
        OpenOptions::new().write(true).open(place)
    }

    fn finish(&self, place: &Path, name: &str) -> io::Result<(PathBuf, String)> {
        mark(place);
        let place = put_in_place(place, &self.downloads, name)?;
        let name = place.file_name().unwrap_or_default().to_string_lossy().into_owned();

        Ok((place, name))
    }

    fn delete(&self, place: &Path) {
        let _ = fs::remove_file(place);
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
