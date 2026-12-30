# Unruffle

Unruffle gives a frustrated parent one thing to do and words to say, within three taps of a short breathing exercise. It covers neurotypical and neurodivergent children ages 3 to 17.

It is a static web app: plain HTML, CSS and JavaScript modules, with no build step, server, analytics or third-party code. It works offline after the first visit.

## Run it locally

```
python3 -m http.server
```

Then open http://localhost:8000. Opening `index.html` directly from the disk does not work.

## Add advice

All built-in advice is in `data/content.json`. To add a book or blog, add an entry to `sources` and cards that use its `id`. No code change is needed.

- Write every action and script from scratch. Do not copy sentences, dialogues, cartoons, checklists or chapter structure from a source.
- Give every card one source.
- Keep an action to 45 characters and a script to 80.
- Do not tag a card `pda` if it relies on rewards, consequences, direct praise or repeated instructions.
- Use direct words when someone could be hurt.
- Never change an `id` once it is published. Parents' own cards refer to them.
- Keep book text, scans, copied notes, children's names and family details out of this repo, including its history.

Check the file before you push. GitHub Actions runs the same check on every push.

```
node scripts/check-content.mjs
```

People who already use the app download new advice the next time they open it online, and see it on the launch after that.

## Change the app

When you change any app file other than `data/content.json`, raise `VERSION` in both `sw.js` and `js/app.js`. Installed copies do not update without it. If you add a file, list it in `FILES` in `sw.js`.

## Publish

In the repository's Settings, open Pages, choose "Deploy from a branch", then `main` and `/ (root)`.

## Icons

The app icons are in `icons/`: `apple-touch-icon.png` (180 px) for iPhone and iPad, and `icon-192.png` and `icon-512.png` for the manifest. To change the icon, replace all three at the same sizes and raise `VERSION` as described above.

## Parents' own cards

Cards a parent writes stay in that device's browser storage and are never sent anywhere. The Export backup and Import backup buttons move them between devices.

## License

No license is granted yet for this code or its content. The cited books and web pages belong to their authors and publishers. The advice is paraphrased from them, and their authors have not endorsed this app.
