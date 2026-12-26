/// Every command needs a permission, and only the page of Vitral has them (src/main.rs)
const COMMANDS: &[&str] = &[
    "device",
    "connect",
    "link",
    "pick",
    "open_again",
    "on_drop",
    "read",
    "create",
    "resume",
    "put",
    "get",
    "cancel",
    "finish",
    "discard",
    "clean",
    "reveal",
    "background",
    "theme",
    "frame",
];

fn main() {
    println!("cargo:rerun-if-env-changed=VITRAL_URL");
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("the app can not be built");
}
