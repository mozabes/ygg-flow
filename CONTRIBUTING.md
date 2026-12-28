# Contributing

Thanks for your interest in `ygg-flow`!

This is a personal project that I build for myself, on my own timeline. Issues and pull requests are welcome, but I may take a while to answer, or say no.

## Issues

The most useful report is the `.yggf` file, what you did, and your browser, graphics card, and system. With WebGPU that is often the whole story.

## Pull requests

1. **Open an issue first** for anything large.
2. **One thing per pull request.**
3. **Use the project's words.** They are in the [README](README.md#the-words). TouchDesigner's own terms stay out of the app and its docs.
4. **The UI is ygg-ui, and charts are ygg-charts.** What they lack gets added there, not made by hand here.
5. **Keep the proof.** After a change in `order/`, run `npm run prove`.
6. **A bug comes with a test** that fails without the fix.

## Checks

CI runs the types, the linter, the tests, and the build. It has no graphics card and no Rattle, so run the rest yourself, with `npm start` in another terminal:

```bash
npm run check:all
npm run prove       # after a change in order/
```
