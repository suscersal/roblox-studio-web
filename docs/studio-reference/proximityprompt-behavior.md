# ProximityPrompt: behaviour specified by Studio's own tests

Source: `ExtraContent/scripts/CoreScripts/Modules/ProximityPromptsTests/` (`Visibility.test.lua`,
`UserInteraction.test.lua`, `PlayerHelper.lua`) in the Studio install. Runs in a Jest/Rhodium harness,
so every statement below is what the tests assert, not a guess.

## Visibility (`Visibility.test.lua`)

- A prompt is shown only while the character is inside `MaxActivationDistance`; leaving the radius fires `PromptHidden`.
- Leaving the camera frame fires `PromptHidden`.
- `RequiresLineOfSight = true` and the line blocked -> `PromptHidden`; with `RequiresLineOfSight = false` a blocked line does **not** hide it.
- Setting the prompt's `Enabled = false` or `ProximityPromptService.Enabled = false` fires `PromptHidden`.
- A prompt with a custom `Style` must not get the default UI (the default UI is only for `Style = Default`).
- Visibility is re-evaluated on Heartbeat (tests wait one frame after toggling `Enabled`).
- **Exclusivity**
  - `OneGlobally`: only one prompt shown among all prompts in range.
  - `OnePerButton`: one prompt per `KeyboardKeyCode`; two prompts with the same key -> 1 shown, different keys -> both shown.
  - `AlwaysShow`: all shown, even with the same key.
- **MaxPromptsVisible**: with 2 prompts in range and `MaxPromptsVisible = 1` only one is shown.
- Default UI structure the tests rely on: ScreenGui `ProximityPrompts` in PlayerGui with BillboardGuis named `Prompt` (and `Indicator` for the far-away indicator state).

## Interaction (`UserInteraction.test.lua`)

- Touch input: the prompt shows a touch/tap icon instead of a key.
- Keyboard: shows `KeyboardKeyCode`; gamepad: shows the button from `GamepadKeyCode`.
- `ActionText`/`ObjectText` must fit in the frame and update within 1 frame after the property changes.
- `Triggered`
  - Click on the prompt fires it when `ClickablePrompt = true` and `HoldDuration = 0`.
  - Only `KeyboardKeyCode` triggers it from the keyboard; any other key must not.
  - Matching gamepad button triggers it.
  - On touch it fires **even if `ClickablePrompt = false`**.
  - With `HoldDuration = h` and the key held: not fired before `h` elapsed, fires on the first frame after `h`; `TriggerEnded` fires only after the key is released (checked one frame later), not at trigger time.
- Hold-by-click (click and hold for `HoldDuration`) is `it.skip`ped in the tests, so its exact behaviour is not specified there.

## Using this in the emulator

Check the emulator's prompt logic against the list above, especially: Exclusivity modes, MaxPromptsVisible, `RequiresLineOfSight`, `PromptHidden`, touch firing regardless of `ClickablePrompt`, and `TriggerEnded` only after release. The tests do not cover `Style=Custom` event plumbing (e.g. `PromptButtonHoldBegan`); check those against the API docs in `content/api_docs`.
