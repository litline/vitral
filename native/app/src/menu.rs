//! An AppImage is only a file: nobody has told the desktop that it is an application, and its window has no icon there.
//! It says it by itself each time that it opens, because the file may have moved, or be another version

use std::path::Path;
use std::{env, fs, io};

use tauri::{AppHandle, Manager};

const NAME: &str = "dev.xuty.vitral";
const ICON: &[u8] = include_bytes!("../icons/icon.png");

pub fn register(app: &AppHandle) {
    // The other installers do it when they are installed
    let Ok(image) = env::var("APPIMAGE") else { return };
    let Ok(data) = app.path().data_dir() else { return };

    // Without it, it only looks worse
    let _ = write(&image, &data);
}

fn write(image: &str, data: &Path) -> io::Result<()> {
    let icon = data.join(NAME).join("icon.png");
    let menu = data.join("applications");

    keep(&icon, ICON)?;
    keep(
        &menu.join(format!("{NAME}.desktop")),
        entry(image, &icon.to_string_lossy()).as_bytes(),
    )
}

/// The desktop looks again at what changes
fn keep(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if fs::read(path).is_ok_and(|before| before == bytes) {
        return Ok(());
    }

    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }

    fs::write(path, bytes)
}

/// With `TryExec`, it disappears from the menu when the file is deleted
fn entry(image: &str, icon: &str) -> String {
    format!(
        "[Desktop Entry]\n\
         Type=Application\n\
         Name=Vitral\n\
         Comment=Files with tags\n\
         Comment[es]=Ficheros con etiquetas\n\
         Exec={}\n\
         TryExec={}\n\
         Icon={}\n\
         Categories=Utility;\n\
         StartupWMClass=vitral\n\
         Terminal=false\n",
        command(image),
        text(image),
        text(icon),
    )
}

fn text(value: &str) -> String {
    value.replace('\\', r"\\")
}

/// A command inside of a text: what is special in it is escaped twice
fn command(path: &str) -> String {
    let mut quoted = String::from('"');

    for letter in path.chars() {
        match letter {
            '%' => quoted.push_str("%%"),
            '\\' => quoted.push_str(r"\\\\"),
            '"' | '`' | '$' => {
                quoted.push_str(r"\\");
                quoted.push(letter);
            }
            _ => quoted.push(letter),
        }
    }

    quoted.push('"');
    quoted
}
