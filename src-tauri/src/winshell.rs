//! Integración con la barra de tareas de Windows: Jump List (menú del clic derecho en el icono)
//! e insignia con el número de servicios caídos.

use std::sync::Mutex;
use tauri::{image::Image, AppHandle, Manager};

/// Elemento de la Jump List: título y enlace `homelab://…` que se abre al pulsarlo.
pub struct JumpItem {
    pub title: String,
    pub link: String,
}

static LAST_JUMP: Mutex<String> = Mutex::new(String::new());
static LAST_BADGE: Mutex<Option<usize>> = Mutex::new(None);

/// Rehace la Jump List si ha cambiado (en un hilo aparte: usa COM).
pub fn update_jump_list(tasks: Vec<JumpItem>, favorites: Vec<JumpItem>) {
    let sig: String = tasks.iter().chain(&favorites).map(|i| format!("{}|{};", i.title, i.link)).collect();
    {
        let mut last = LAST_JUMP.lock().unwrap();
        if *last == sig {
            return;
        }
        *last = sig;
    }
    std::thread::spawn(move || {
        #[cfg(windows)]
        if let Err(e) = imp::jump_list(&tasks, &favorites) {
            eprintln!("Jump List: {e}");
            LAST_JUMP.lock().unwrap().clear();
        }
    });
}

/// Insignia en el icono de la barra de tareas con el número de caídas (0 = sin insignia).
pub fn set_badge(app: &AppHandle, down: usize) {
    {
        let mut last = LAST_BADGE.lock().unwrap();
        if *last == Some(down) {
            return;
        }
        *last = Some(down);
    }
    if let Some(w) = app.get_window("main") {
        let _ = w.set_overlay_icon(if down == 0 { None } else { Some(badge(down)) });
    }
}

/// Dígitos de 3×5 píxeles (y "+" para más de 9).
const GLYPHS: [[u8; 5]; 10] = [
    [0b111, 0b101, 0b101, 0b101, 0b111], // 0 (no se usa)
    [0b010, 0b110, 0b010, 0b010, 0b111],
    [0b111, 0b001, 0b111, 0b100, 0b111],
    [0b111, 0b001, 0b111, 0b001, 0b111],
    [0b101, 0b101, 0b111, 0b001, 0b001],
    [0b111, 0b100, 0b111, 0b001, 0b111],
    [0b111, 0b100, 0b111, 0b101, 0b111],
    [0b111, 0b001, 0b010, 0b010, 0b010],
    [0b111, 0b101, 0b111, 0b101, 0b111],
    [0b111, 0b101, 0b111, 0b001, 0b111],
];
const PLUS: [u8; 5] = [0b000, 0b010, 0b111, 0b010, 0b000];

/// Círculo rojo de 16×16 con el número en blanco.
fn badge(n: usize) -> Image<'static> {
    const S: usize = 16;
    let mut px = vec![0u8; S * S * 4];
    for y in 0..S {
        for x in 0..S {
            let (dx, dy) = (x as f32 - 7.5, y as f32 - 7.5);
            let a = (8.0 - (dx * dx + dy * dy).sqrt()).clamp(0.0, 1.0);
            let i = (y * S + x) * 4;
            px[i..i + 4].copy_from_slice(&[220, 38, 38, (a * 255.0) as u8]);
        }
    }
    let glyph = if n > 9 { PLUS } else { GLYPHS[n] };
    // Cada píxel del dígito ocupa 2×2: 6×10 centrado.
    let (ox, oy) = (5, 3);
    for (row, bits) in glyph.iter().enumerate() {
        for col in 0..3 {
            if bits & (0b100 >> col) != 0 {
                for (sx, sy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
                    let (x, y) = (ox + col * 2 + sx, oy + row * 2 + sy);
                    let i = (y * S + x) * 4;
                    px[i..i + 4].copy_from_slice(&[255, 255, 255, 255]);
                }
            }
        }
    }
    Image::new_owned(px, S as u32, S as u32)
}

#[cfg(windows)]
mod imp {
    use super::JumpItem;
    use windows::{
        core::{Interface, HSTRING, PWSTR},
        Win32::{
            Storage::EnhancedStorage::PKEY_Title,
            System::{
                Com::{
                    CoCreateInstance, CoInitializeEx, CoTaskMemAlloc, CoUninitialize, StructuredStorage::PROPVARIANT, CLSCTX_INPROC_SERVER,
                    COINIT_APARTMENTTHREADED,
                },
                Variant::VT_LPWSTR,
            },
            UI::Shell::{
                Common::{IObjectArray, IObjectCollection},
                DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW,
                PropertiesSystem::IPropertyStore, ShellLink,
            },
        },
    };

    unsafe fn link(exe: &HSTRING, item: &JumpItem) -> windows::core::Result<IShellLinkW> {
        let l: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        l.SetPath(exe)?;
        l.SetArguments(&HSTRING::from(item.link.as_str()))?;
        l.SetIconLocation(exe, 0)?;
        l.SetDescription(&HSTRING::from(item.title.as_str()))?;
        // El texto visible de la Jump List es la propiedad Título del acceso directo.
        // PROPVARIANT libera el texto con CoTaskMemFree al destruirse: hay que reservarlo con CoTaskMemAlloc.
        let wide: Vec<u16> = item.title.encode_utf16().chain(std::iter::once(0)).collect();
        let buf = CoTaskMemAlloc(wide.len() * 2) as *mut u16;
        if buf.is_null() {
            return Err(windows::core::Error::from_hresult(windows::Win32::Foundation::E_OUTOFMEMORY));
        }
        std::ptr::copy_nonoverlapping(wide.as_ptr(), buf, wide.len());
        let mut pv = PROPVARIANT::default();
        (*pv.Anonymous.Anonymous).vt = VT_LPWSTR;
        (*pv.Anonymous.Anonymous).Anonymous.pwszVal = PWSTR(buf);
        let store: IPropertyStore = l.cast()?;
        store.SetValue(&PKEY_Title, &pv)?;
        store.Commit()?;
        Ok(l)
    }

    unsafe fn collection(exe: &HSTRING, items: &[JumpItem]) -> windows::core::Result<IObjectArray> {
        let c: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
        for it in items {
            c.AddObject(&link(exe, it)?)?;
        }
        c.cast()
    }

    pub fn jump_list(tasks: &[JumpItem], favorites: &[JumpItem]) -> crate::error::Result<()> {
        let exe = std::env::current_exe()?;
        let exe = HSTRING::from(exe.as_os_str());
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let r = (|| -> windows::core::Result<()> {
                let list: ICustomDestinationList = CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
                let mut min_slots = 0u32;
                let _removed: IObjectArray = list.BeginList(&mut min_slots)?;
                if !favorites.is_empty() {
                    let favs = collection(&exe, favorites)?;
                    // Falla si el usuario tiene desactivados los elementos recientes en Windows:
                    // entonces las favoritas van con las tareas.
                    if list.AppendCategory(&HSTRING::from("Favoritas"), &favs).is_err() {
                        let all: Vec<&JumpItem> = tasks.iter().chain(favorites).collect();
                        let owned: Vec<JumpItem> =
                            all.iter().map(|i| JumpItem { title: i.title.clone(), link: i.link.clone() }).collect();
                        list.AddUserTasks(&collection(&exe, &owned)?)?;
                        return list.CommitList();
                    }
                }
                list.AddUserTasks(&collection(&exe, tasks)?)?;
                list.CommitList()
            })();
            CoUninitialize();
            // windows::core::Error no tiene variante propia: solo se registra en el log.
            r.map_err(|e| crate::error::Error::Other(e.to_string()))
        }
    }
}
