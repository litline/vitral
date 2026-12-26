/// The page never talks with it: it goes through the commands of the app
fn main() {
    tauri_plugin::Builder::new(&[]).android_path("kotlin").build();
}
