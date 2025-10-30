use lofty::{
    file::{AudioFile, TaggedFileExt},
    prelude::ItemKey,
    probe::Probe,
};
use serde::Serialize;
use specta::specta;
use specta::Type;
use specta_typescript::Typescript;
use tauri::command;
use tauri_specta::{collect_commands, Builder};

#[derive(Debug, Serialize, Type)]
pub struct Tag {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub year: u32,
}

#[derive(Debug, Serialize, Type)]
pub struct TrackMetadata {
    pub path: String,
    pub duration: f64,
    pub tags: Vec<Tag>,
}

async fn metadata(paths: Vec<String>) -> Result<Vec<TrackMetadata>, String> {
    let mut out = vec![];
    for p in paths {
        match Probe::open(&p).and_then(|p| p.read()) {
            Ok(tagged) => {
                let properties = tagged.properties();
                let tags_vec: Vec<Tag> = tagged
                    .tags()
                    .iter()
                    .map(|t| Tag {
                        title: t
                            .get_string(&ItemKey::TrackTitle)
                            .unwrap_or_default()
                            .to_string(),
                        artist: t
                            .get_string(&ItemKey::TrackArtist)
                            .unwrap_or_default()
                            .to_string(),
                        album: t
                            .get_string(&ItemKey::AlbumTitle)
                            .unwrap_or_default()
                            .to_string(),
                        year: t
                            .get_string(&ItemKey::Year)
                            .unwrap_or_default()
                            .parse::<u32>()
                            .unwrap_or(0),
                    })
                    .collect();

                out.push(TrackMetadata {
                    path: p,
                    duration: properties.duration().as_secs_f64(),
                    tags: tags_vec,
                });
            }
            Err(e) => {
                // Option A: skip and continue, collect error info inside the type:
                // out.push(TrackMetadata { path: p, duration: 0.0, tags: vec![], error: Some(e.to_string()) });

                // Option B: return Err for whole function (choose what fits your app)
                return Err(format!("failed to read {}: {}", p, e));
            }
        }
    }
    Ok(out)
}

#[command]
#[specta]
async fn read(paths: Vec<String>) -> Result<Vec<TrackMetadata>, String> {
    metadata(paths).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = Builder::<tauri::Wry>::new().commands(collect_commands![read]);

    builder
        .export(Typescript::default(), "../bindings.ts")
        .expect("Failed to export typescript bindings");

    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![read])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
