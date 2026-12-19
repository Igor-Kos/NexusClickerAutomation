# Simplified Chinese release checklist

- Keep English, Russian, and 简体中文 as the three entry points at the top of the main README. Keep README.zh-CN.md version-synced with install, sign-in, permissions, retry, and troubleshooting steps.
- Translate desktop menus, setup steps, settings, error messages, and new runner status strings in localization_zh.py. Keep variable names in formatting placeholders unchanged; check the catalog against English in CI.
- Maintain Simplified Chinese instructions in the extension permission popup and release quick-start. Use Firefox, Edge, and Chrome UI labels that match a tested browser build. Review wording with a Chinese reader before shipping screenshots or store copy.
- Validate a clean Windows setup in zh-CN (browser sign-in, extension consent, Vortex readiness, one file, and one deliberate recovery). Switch app languages mid-run and confirm the worker, count, retry state, and log survive.
- Track Vortex interface languages separately. The desktop app can be Chinese while Vortex must still expose the English download button. Do not remove that note until the Chinese Vortex UI automation has been verified independently.
