//! Comandos Tauri que llama la interfaz (`invoke(...)`), agrupados por tema.

pub mod apps;
pub mod desktop;
pub mod discovery;
pub mod docker;
pub mod files;
pub mod projects;
pub mod server;
pub mod settings;

use crate::{
    db::Settings,
    projects::Srv,
    AppState,
};

use crate::error::Result;

/// Todos los comandos que puede invocar la interfaz.
pub fn handler() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        crate::defaults::get_defaults,
        apps::list_apps,
        apps::add_app,
        apps::add_container_app,
        apps::restore_app,
        apps::update_app,
        apps::refresh_icon,
        apps::fetch_image,
        apps::delete_app,
        apps::reorder_apps,
        apps::mark_seen,
        apps::list_ignored,
        apps::unignore,
        apps::get_status,
        apps::refresh_status,
        settings::get_settings,
        settings::save_settings,
        settings::export_config,
        settings::import_config,
        discovery::run_discovery,
        discovery::get_last_report,
        discovery::is_discovering,
        discovery::tailscale_devices,
        docker::docker_list,
        docker::docker_cached,
        docker::docker_action,
        docker::docker_logs,
        docker::docker_stats,
        files::files_list,
        files::files_mkdir,
        files::files_rename,
        files::files_trash,
        files::files_trash_list,
        files::files_restore,
        files::files_delete,
        files::files_empty_trash,
        files::files_read,
        files::files_tree,
        files::files_open_text,
        files::files_save_text,
        files::files_download,
        files::files_upload_start,
        files::files_upload_chunk,
        files::files_upload_finish,
        files::files_upload_cancel,
        server::server_info,
        server::server_reboot,
        projects::projects_status,
        projects::project_template,
        projects::github_repo_info,
        projects::project_create,
        projects::project_deploy,
        projects::project_pause,
        projects::project_resume,
        projects::project_get_env,
        projects::project_set_env,
        projects::project_timer_log,
        projects::project_history,
        projects::project_history_log,
        projects::project_set_auto,
        projects::project_remove,
        projects::project_update_deploy_script,
        projects::project_server_doctor,
        projects::project_server_init,
        crate::appwin::app_window_open,
        crate::appwin::app_window_info,
        crate::appwin::app_window_list,
        crate::appwin::app_window_zoom,
        crate::appwin::app_bar_expand,
        crate::tabs::tab_open,
        crate::tabs::tab_set_bounds,
        crate::tabs::tab_hide_all,
        crate::tabs::tab_close,
        crate::tabs::tab_navigate,
        crate::tabs::tab_nav,
        crate::tabs::tab_find,
        crate::tabs::ui_focus,
        crate::terminal::term_open,
        crate::terminal::term_write,
        crate::terminal::term_resize,
        crate::terminal::term_close,
        crate::launcher::launcher_hide,
        crate::launcher::launcher_resize,
        crate::launcher::show_main_window,
        crate::deeplink::ui_ready,
        desktop::autostart_get,
        desktop::autostart_set,
        crate::updater::update_check,
        crate::updater::update_install,
    ]
}

fn target_of(s: &Settings) -> Result<String> {
    let t = s.ssh_target.trim().to_string();
    if t.is_empty() {
        Err("Configura el acceso SSH al servidor en Ajustes".into())
    } else {
        Ok(t)
    }
}

/// Destino SSH de los ajustes, o un error que pide configurarlo.
pub(crate) fn ssh_target(state: &AppState) -> Result<String> {
    target_of(&state.settings())
}

/// Servidor + carpeta de despliegue de proyectos según los ajustes.
pub(crate) fn srv(state: &AppState) -> Result<Srv> {
    let s = state.settings();
    Ok(Srv { target: target_of(&s)?, dir: s.projects_dir.trim().to_string() })
}
