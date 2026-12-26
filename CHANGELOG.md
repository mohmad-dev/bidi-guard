# Changelog

All notable changes to this project will be documented in this file.

## [0.4.0] - 2026-12-26

### Fixed

- Svelte source scanning now skips script and style blocks, preserving original line numbers. Thanks to @karabarez (#6).

## [0.3.0] - 2026-12-25

### Fixed

- Vue SFC (`.vue`) source scanning now skips `<script>`, `<script setup>`, and `<style>` blocks (including template-less SFCs), preserving original line numbers, so script/style content no longer produces false positives. Thanks to @MikeiasYuri (#4).

## [0.2.0] - 2026-12-25

### Added

- Astro (`.astro`) source scanning with frontmatter skipping, preserving original line numbers. Thanks to @MikeiasYuri (#2).

## [0.1.0] - 2026-12-25

### Added

- Initial release: bidirectional-text checks for Arabic/Hebrew UI strings, CLI, and source scanning for hardcoded Arabic/UI text in markup and source files.
