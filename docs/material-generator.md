# Генератор материалов (Material Generator)

В `roblox-studio-web` встроен генератор материалов: он умеет получить PBR-карты
материала через родной Roblox Material Generator (Open Cloud Generative AI),
сгенерировать карты локально (процедурный fallback) и применить результат к
выбранному `Part`, создав/обновив `MaterialService` и `MaterialVariant` в `.rbxl`.

## Быстрый старт

1. Откройте сцену (`.rbxl` или шаблон) и **выберите `Part`** в Explorer или кликом
   во вьюпорте.
2. Нажмите кнопку **🎨** в верхней панели (она стоит рядом с «Аккаунт» / «Publish»).
3. Введите описание материала (до 1000 символов), например:
   `старая деревянная доска с трещинами` / `old wooden plank with cracks`.
4. Выберите число сэмплов **1–4** (по умолчанию 2).
5. Нажмите **«Сгенерировать (Roblox)»** и дождитесь превью четырёх карт
   (`Color`, `Normal`, `Metalness`, `Roughness`). В окне появятся варианты
   «Вариант 1…N» — выберите нужный.
6. Нажмите **«Загрузить в Roblox»** — выбранный вариант загрузится в Roblox и
   получит постоянные `rbxassetid://…` для применения в `.rbxl`.
7. Проверьте параметры:
   - **Имя MaterialVariant** — по умолчанию `GeneratedMaterial` (до 100 символов);
   - **BaseMaterial** — по умолчанию `Plastic (256)`, список из 35 материалов;
   - **StudsPerTile** — по умолчанию `10` (от `0.1` до `1000`).
8. Нажмите **«Применить к выбранному Part»**.

После применения окно закроется, дерево сцены обновится, выбранный `Part`
останется выделенным. В Explorer появятся `MaterialService` и дочерний
`MaterialVariant`; у `Part` будут выставлены `MaterialVariantSerialized` (имя
варианта) и `Material` (выбранный `BaseMaterial`).

> **Качество:** текстуры `MaterialVariant` рисуются только при качестве **High**
> (кнопка `High` в левом верхнем углу вьюпорта). На `Low`/`Med` карты не
> отображаются, хотя сохраняются в файле. Если качество ниже High, редактор
> покажет предупреждение после применения.

## Если Roblox API недоступен — локальная генерация

Если нет API-ключа/входа в аккаунт или Roblox вернул ошибку (например,
`GenerationNotEnabled`, `QuotaExceeded`, `AccountingUserHasNoBudget`), нажмите
**«Локально»** в том же окне.

- Карты строятся процедурно на сервере (128×128 PNG, 4 карты: color / normal /
  metalness / roughness), детерминированно по промпту (одинаковый промпт даёт
  одинаковый результат; у `/api/material/local` есть необязательный `seed`).
- Стили выбираются по ключевым словам в промпте (русским и английским):
  `wood`/дерево, `brick`/кирпич, `metal`/металл (золото/бронза — тёплый оттенок),
  `grass`/трава, `sand`/песок, `marble`/мрамор, `lava`/лава, `ice`/лёд,
  `fabric`/ткань, `stone`/камень; иначе — `generic`.
- Карты сохраняются в кэш `rsw_material_cache` в `RSW_DATA_DIR` (или во временной
  папке системы), вне репозитория. Кэш можно удалить в любой момент.
- В `MaterialVariant` записываются значения `localmat:<token>:<kind>`.

**Важно:** `localmat:` — внутренний формат редактора. Он работает только в
`roblox-studio-web`; настоящий Roblox Studio такие карты **не отрисует** (и при
загрузке `.rbxl` в Studio они останутся нерабочими). Для переносимого материала
нужен путь через **«Сгенерировать (Roblox)» → «Загрузить в Roblox»**.

## Откуда берётся доступ к Roblox

Нужен один из двух вариантов (backend сначала пробует API-ключ, затем cookie):

1. **Open Cloud API key.** Создайте ключ на
   <https://create.roblox.com/dashboard/credentials> с правами
   `asset-generation:write` и `asset-generation:read` и укажите его в
   «Аккаунт → Open Cloud API key» либо через переменную окружения
   `ROBLOX_API_KEY` / файл `roblox_apikey.json` в `RSW_DATA_DIR`. Ключ хранится
   только на сервере и не отдаётся в браузер.
2. **Вход в аккаунт Roblox** через окно «Аккаунт» (`.ROBLOSECURITY` вводится
   вручную; пароль Roblox нигде не запрашивается). Cookie хранится локально и
   не пишется в логи. Для Material Generator cookie используется как fallback.

Никакие ключи, cookie и подписанные CDN-ссылки не логируются и не коммитятся.

### Ограничения и ошибки

- Material Generation API помечен Roblox как **EXPERIMENTAL** и может быть не
  включён для аккаунта/ключа.
- Лимиты: генерация — 60 запросов/мин, статус/загрузка — 600/мин; промпт до
  1000 символов, сэмплов 1–4.
- Ожидание генерации — до 240 с, загрузки — до 180 с; по таймауту можно
  повторить или перейти на локальную генерацию.
- Превью временных CDN-ссылок идёт через сервер: разрешены только HTTPS и
  `rbxcdn.com` / `*.rbxcdn.com` (включая редиректы), до 8 МБ на карту, кэш до
  32 записей / 48 МБ. Сами подписанные URL не логируются.
- Понятные пользователю сообщения об ошибках показываются на русском или
  английском (язык интерфейса); коды Roblox (`GenerationNotEnabled`,
  `NotAuthenticated`, `BadRequestParamsOutOfRange`, `TextFullyFiltered`,
  `ImageModeration`, `ImageFiltered`, `MapGenerationFailed`, `UploadFailed`,
  `BadUploadSamples`, `OperationDoesNotExist`, `OperationNotComplete`,
  `QuotaExceeded` и др.) прокидываются в ответ API.

### Если операция долго остаётся в `Pending`

Иногда Roblox принимает запрос, возвращает `operationId`, но сам держит
операцию в статусе `Pending` и не переводит её в `Complete`/`Failed` (сервис
экспериментальный и может быть недоступен для аккаунта). В этом случае редактор
не ошибается в разборе ответа: через 30 секунд ожидания под статусом появляется
подсказка. Таймер ожидания общий с момента нажатия кнопки: 240 с для генерации и
180 с для загрузки (включая время стартового запроса), после чего показывается
точное прошедшее время и можно повторить попытку. В любой момент ожидания можно
нажать **«Локально»** — текущий запрос Roblox отменится в интерфейсе, а локальные
карты сгенерируются по текущему промпту. Что ещё можно попробовать:

- указать Open Cloud API-ключ с правами `asset-generation:read` и
  `asset-generation:write` вместо cookie (в OpenAPI эти скоупы помечены
  `firstPartyOAuthOnly`, поэтому с ключом может не заработать);
- задать промпт на английском, например `soft colorful plasticine clay`;
- открыть родной Material Generator в Roblox Studio на компьютере: если там
  тоже `Pending`, проблема на стороне аккаунта или сервиса Roblox.

Локальная генерация от Roblox не зависит и работает всегда; её карты
(`localmat:…`) видны только в этом редакторе.

## Что именно меняется в сцене

`POST /api/material/apply` выполняется под блокировкой совместной работы и
создаёт одну операцию истории (undo/redo):

- находит корневой `MaterialService` (если его нет — создаёт root-сервис);
- ищет `MaterialVariant` с тем же именем: существующий обновляется **на месте**
  (ref, `HistoryId`/`UniqueId` сохраняются), новый создаётся рядом с `MaterialService`;
- записывает явные типы свойств (`prop_types`) и полный набор свойств
  `MaterialVariant`: `Name`, `BaseMaterial`, `StudsPerTile`, `ColorMap`,
  `NormalMap`, `MetalnessMap`, `RoughnessMap` (`rbxassetid://N` или
  `localmat:<token>:<kind>`), `AlphaMode=3`, `MaterialPattern=0`,
  `EmissiveStrength=1.0`, `EmissiveTint` (белый), `EmissiveMaskContent=""`,
  `CustomPhysicalProperties=None`, `Transparency=0.0` и служебные поля;
- на выбранном `Part` выставляет `MaterialVariantSerialized` = имя варианта,
  `Material` = `BaseMaterial`, помечает объект изменённым и бампает версию сцены.

При совместной работе (комната/сервер) изменения уходят другим клиентам как
обычные операции `put`/`set`/`rm`; Undo/Redo работает и для новых, и для
обновлённых вариантов.

## HTTP API для интеграций

Подробные схемы запросов/ответов и коды статусов — в
[`roblox-api.md`](roblox-api.md) (раздел Material Generator) и
[`api-dump.md`](api-dump.md). Язык сообщений — заголовок `X-Lang: ru` или `en`.

| Маршрут | Назначение | Основные поля |
|---|---|---|
| `POST /api/material/generate` | Запуск генерации в Roblox | `{prompt, samples?}` → `{ok, status, via, data:{operationId, …}}` |
| `POST /api/material/status` | Опрос генерации | `{operationId}` → `{ok, status, via, data:{status, materials?, error?}}` |
| `POST /api/material/upload` | Загрузка выбранного сэмпла в Roblox | `{operationId, sampleIds:[int]}` → `{ok, status, via, data:{operationId, …}}` |
| `POST /api/material/upload-status` | Опрос загрузки | `{operationId}` → `{ok, status, via, data:{status, materials?, error?}}` |
| `POST /api/material/preview` | Прокси превью временной CDN-карты | `{url}` → `{ok, token, url}`; затем `GET /api/material/map/<token>` |
| `POST /api/material/local` | Локальная процедурная генерация | `{prompt, seed?}` → `{ok, token, local, maps:{color,normal,metalness,roughness}, previews}` |
| `GET /api/material/map-file/<token>/<kind>.png` | PNG локальной карты (`color`, `normal`, `metalness`, `roughness`) | бинарный ответ `image/png` |
| `POST /api/material/apply` | Создание/обновление `MaterialVariant` и применение к `Part` | `{ref, name?, baseMaterial?, studsPerTile?, maps:{color,normal,metalness,roughness}}` → `{ok, ref, name, baseMaterial, studsPerTile, maps, service:{ref, created}, materialVariant:{ref, created}}` |
| `GET /material.js` | Фронтенд-модуль кнопки 🎨 | JavaScript |

Формат `maps` в `apply`: `rbxassetid://N`, числовая строка `N` (нормализуется
в `rbxassetid://N`), `localmat:<16hex>:<kind>` (должен совпадать с `kind`) или
пустая строка. `ref` — ref выбранного `Part` в сцене; `baseMaterial` — числовой
enum из списка материалов (256 = Plastic); `studsPerTile` — число 0.1…1000.

## Для разработчиков

- Исходники: backend — `src/app/06-part.py` (раздел Material Generator) и
  `src/app/01-usr-bin-env.py` (`_material_map_ref`), UI — `material.js`
  (подключается в `index.html`), рендер/применение — `src/app/02-collaboration-people-one.py`
  и `src/script/03-selection-the-viewport.js` (`getTiledTexture`).
- После правок в `src/` соберите `app.py`/`script.js`: `python3 tools/build.py`.
- Каталоги API генерируются, их не редактируют вручную:
  `python3 tools/dump_api.py` и `python3 tools/dump_roblox_api.py`.
- Быстрая проверка без Roblox: локальная генерация работает без ключа —
  откройте окно 🎨, введите промпт и нажмите «Локально»; применение к `Part`
  также не требует сети. Синтаксис/тесты: `node --check material.js script.js`,
  `python3 -m py_compile app.py rbxl_parser.py`,
  `python3 tests/test_remote_gate.py`.
