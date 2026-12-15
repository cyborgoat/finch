fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/tap.m");
        cc::Build::new()
            .file("src/tap.m")
            .flag("-fobjc-arc")
            .flag("-Wno-unused-parameter")
            .compile("finch_tap");
        for framework in ["Foundation", "CoreAudio", "AVFoundation"] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
    }
    tauri_build::build()
}
