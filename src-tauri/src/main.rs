// Evita que se abra una consola extra en Windows en release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    homelab_hub_lib::run()
}
