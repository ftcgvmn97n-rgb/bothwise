<p align="center"><img src="docs/icon-192.png" width="110" alt="Bothwise icon"></p>
<h1 align="center">Bothwise</h1>
<p align="center">Ask once. OpenAI and Claude both answer, read each other's work, then give you one combined answer.<br>Free and open source. Works on Mac, Windows, iPhone and Android.</p>
<p align="center"><a href="https://ftcgvmn97n-rgb.github.io/bothwise/"><b>Open Bothwise</b></a></p>

![A question with one combined answer](images/computer-combined.png)

| What each one said | Dark mode |
|---|---|
| ![Both answers](images/computer-both-answers.png) | ![Dark mode](images/dark-combined.png) |

| On a phone | Connect your accounts |
|---|---|
| ![On a phone](images/phone-combined.png) | ![Accounts](images/phone-accounts.png) |

The chats in these pictures are made-up samples.

**This is the first version.** It has been tested with pretend services and in the Chrome and Safari engines on a Mac, but not yet with paid accounts or on every kind of phone. Please report problems under Issues.

## What it does

- Ask **both** assistants, or just one
- **Let them discuss**: each reads the other's answer and points out mistakes
- **One combined answer**, with both originals a tap away
- Separate saved chats, with search, rename and export
- Stop at any time, and ask one assistant again without redoing everything
- Tidy formatting for lists, tables and code, in light and dark mode

## Start using it

1. Open [the app](https://ftcgvmn97n-rgb.github.io/bothwise/) in Chrome, Edge or Safari (a version from the last two years).
2. Press **Connect your accounts** and paste an API key from [OpenAI](https://platform.openai.com/api-keys), [Anthropic](https://platform.claude.com/settings/keys), or both.
3. Ask something.

To keep it like a normal app:

| Device | How |
|---|---|
| iPhone, iPad | In Safari: Share → **Add to Home Screen** |
| Android | In Chrome: menu → **Install app** or **Add to Home screen** |
| Windows, Mac | In Chrome or Edge: the install icon in the address bar. In Safari on a Mac: File → **Add to Dock** |

Nothing is downloaded from an app store, and there are no "unknown developer" warnings.

## What it costs

Bothwise is free. **OpenAI and Anthropic charge your own API account for what you use.** A ChatGPT or Claude subscription doesn't cover it. With everything turned on, one question makes 5 requests. Our rough estimate is 5 to 10 US cents for a medium-length question with the recommended models. Long chats and bigger models cost more.

**Before you start, set a spending limit on both websites.**

## Keeping your key safe

An API key can spend your money, so treat it like a password.

- **Both companies advise against using keys inside web pages.** Their main worry is an app maker's own key sitting in a page that anyone can read. Bothwise contains no key: you type in yours, and it goes straight from your device to that company. Some risk remains, because anyone who could change the web page, or a harmful browser extension, could read it.
- Make a separate key just for Bothwise, with a low spending limit and an expiry date. You can cancel it on the company's website at any time.
- By default the app stops using your keys once you close the tab or app. Turn on **Remember my keys on this device** to keep them. Either way they aren't locked with a password, and the browser may leave traces on the device. On a computer you share, press **Disconnect** when you finish, or don't connect at all.
- The page loads only its own files, uses no outside code, and its browser rules let it contact only the two companies.

## Good to know

- Chats stay in the browser you used. They don't move between your devices. Clearing the browser's website data deletes them, and Safari may delete them after about a week without a visit unless you add the app to your Home Screen or Dock. Export what you want to keep.
- On a phone, keep the app open while it answers. Switching away can interrupt it; **Try again** asks only for what's missing.
- The assistants can only write text. They can't look things up online, open files or do anything on your device, and they may be out of date.
- AI can be wrong, even when both agree.

More: [PRIVACY.md](PRIVACY.md).

## Why API keys and not my subscription?

Anthropic doesn't allow other apps to use people's Claude plans without its approval, and points developers to [API keys](https://code.claude.com/docs/en/legal-and-compliance). OpenAI has a [ChatGPT sign-in for open-source apps](https://developers.openai.com/siwc/token-sharing-open-source), but it works by sending you back to a program running on your own computer, which a web page or phone can't do.

## For developers

Plain JavaScript with no packages and nothing to build. The app is the `docs` folder.

- `node tests/try-it.mjs` opens it with pretend services: no keys, no cost.
- `node --test tests/core.test.mjs` runs the tests.
- To host your own copy, publish `docs` on any https host. On GitHub: Settings → Pages → Deploy from a branch → `/docs`. Every Pages site under one GitHub account shares the same browser storage, so use an account or organization with no other sites, or its own domain. Otherwise those other pages could read saved keys.

## Licence

[MIT](LICENSE). Bothwise is an independent project. It isn't made, endorsed or sponsored by OpenAI or Anthropic. Their names are used only to say which services it connects to.
