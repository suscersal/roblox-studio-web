<div align="center">

# 🎮 Roblox Studio Web

**Редактор `.rbxl` в браузере и на Android · `.rbxl` editor for the browser and Android**

[![Build](https://github.com/suscersal/roblox-studio-web/actions/workflows/build-and-release.yml/badge.svg)](https://github.com/suscersal/roblox-studio-web/actions/workflows/build-and-release.yml)
[![Downloads](https://img.shields.io/github/downloads/suscersal/roblox-studio-web/total?label=downloads)](https://github.com/suscersal/roblox-studio-web/releases)
[![License](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

[📱 Скачать APK / Download APK](https://github.com/suscersal/roblox-studio-web/releases/latest/download/app-debug.apk) · [🌐 Сайт / Website](https://suscersal.github.io/roblox-studio-web/) · [Русский](#-русский) · [English](#-english)

<img src="screenshots/1.png" width="45%"> <img src="screenshots/2.png" width="45%">
<img src="screenshots/3.png" width="45%"> <img src="screenshots/4.png" width="45%">

</div>

> Неофициальный проект, не связан с Roblox Corporation. / Unofficial project, not affiliated with Roblox Corporation.

## 🇷🇺 Русский

Аналог Roblox Studio на **Flask + Three.js** с собственным бинарным парсером `.rbxl`. Эмуляция неполная: не всё работает как в настоящей Studio, полноценных тестов пока нет.

### Возможности

- **Редактор:** открытие и сохранение `.rbxl`, Explorer, свойства, 3D-вьюпорт, перемещение, поворот и масштаб
- **Скрипты и Play:** редактор Lua, запуск скриптов и GUI (Lua VM fengari), физика и управление персонажем — экспериментально
- **Расширения:** плагины `.lua` / `.luau` / `.rbxm`, Toolbox, ИИ-ассистент, совместная работа по коду комнаты
- **Облако:** открытие и публикация мест через Roblox
- **Материалы:** генератор материалов Roblox (Open Cloud Generative AI), локальный procedural fallback и применение MaterialVariant к выбранному Part — [как пользоваться](docs/material-generator.md)
- **Интерфейс:** стиль macOS, горизонтальная раскладка для телефона, эффект стекла, русский и английский
- **Android:** приложение с обновлениями по воздуху и откатом неудачного обновления

### Запуск

```bash
git clone https://github.com/suscersal/roblox-studio-web.git
cd roblox-studio-web
pip install flask zstandard   # zstandard нужен для новых файлов Roblox
python3 app.py place.rbxl     # имя файла необязательно
```

Откройте `http://localhost:47182` (если порт занят, адрес будет в консоли). Сборка Android: [`android/README-ANDROID.md`](android/README-ANDROID.md).

## 🇬🇧 English

A Roblox Studio clone built with **Flask + Three.js** and a custom binary `.rbxl` parser. The emulation is partial: not everything behaves like real Studio, and there is no full test suite yet.

### Features

- **Editor:** open and save `.rbxl`, Explorer, properties, 3D viewport, move, rotate and scale
- **Scripts & Play:** Lua editor, script and GUI execution (fengari Lua VM), physics and character controls — experimental
- **Extensions:** `.lua` / `.luau` / `.rbxm` plugins, Toolbox, AI assistant, room-code collaboration
- **Cloud:** open and publish places through Roblox
- **Materials:** Roblox Material Generator (Open Cloud Generative AI), local procedural fallback and applying a MaterialVariant to the selected Part — [how to use](docs/material-generator.md) (Russian)
- **Interface:** macOS style, landscape phone layout, glass effect, English and Russian
- **Android:** app with over-the-air updates and rollback of a failed update

### Run

```bash
git clone https://github.com/suscersal/roblox-studio-web.git
cd roblox-studio-web
pip install flask zstandard   # zstandard is needed for newer Roblox files
python3 app.py place.rbxl     # the file is optional
```

Open `http://localhost:47182` (if the port is busy, the console shows the address). Android build: [`android/README-ANDROID.md`](android/README-ANDROID.md).

## ⌨️ Горячие клавиши / Shortcuts

| Клавиши / Keys | Действие | Action |
|---|---|---|
| `Ctrl+O` | Открыть | Open |
| `Ctrl+S` | Сохранить | Save |
| `Ctrl+Shift+S` | Сохранить как | Save as |
| `Delete` | Удалить объект | Delete object |
| `Escape` | Закрыть / снять выделение | Close / deselect |
| `F` | Камера на объект | Focus selection |
| `F5` | Обновить сцену | Refresh viewport |

## Авторство / Credits

Значительная часть кода и этот README написаны с помощью Claude. / A large part of the code and this README were written with the help of Claude.

## 📄 License / Лицензия

Copyright (C) 2026 suscersal. [AGPL-3.0-only](LICENSE).
Versions released earlier remain under GPL-3.0. Third-party files (`vendor/`, Roblox resources in `content/`, `asset_cache/`) are not covered and keep their owners’ terms.

Ранее выпущенные версии остаются под GPL-3.0. Сторонние файлы (`vendor/`, ресурсы Roblox в `content/` и `asset_cache/`) под эту лицензию не попадают.
