fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Use vendored protoc unless the user explicitly supplied PROTOC.
    if std::env::var_os("PROTOC").is_none() {
        if let Ok(path) = protoc_bin_vendored::protoc_bin_path() {
            std::env::set_var("PROTOC", path);
        }
    }

    tonic_build::configure()
        .build_server(true)
        .build_client(true)
        .compile_protos(&["proto/agent_runtime.proto"], &["proto"])?;

    println!("cargo:rerun-if-changed=proto/agent_runtime.proto");
    Ok(())
}
