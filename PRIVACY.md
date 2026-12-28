# Privacy

Bothwise has no account, server, analytics, cookies or ads. The people who make it receive nothing from you. Whoever hosts the web page (such as GitHub) can see that your device opened it, as with any website, but not your chats or keys.

**On your device**
- Chats are saved in your browser's storage. They aren't encrypted by the app.
- API keys are kept for the current tab or app session. Reopening a closed tab can bring them back, and the browser may leave traces of them on the device. If you turn on "Remember my keys on this device", they stay in your browser's storage until you disconnect. They aren't locked with a password. They are never put in chats or exports.
- Deleting a chat removes it from the app for good.

**What leaves your device**
- When you ask something, your question and up to 8 recent questions and answers from that chat go straight to the companies you chose: OpenAI, Anthropic or both.
- Each company also sees the other one's answers: when "Let them discuss" or "One combined answer" is on, and in follow-up questions, which include earlier answers from both.
- Connecting an account, or opening the accounts screen, sends that key to its own company to fetch the list of models.
- Images in answers are never loaded. A link opens only after you tap it and confirm the address.

**What the companies do with it**
Both say they don't train on API data by default, and that they keep it for a limited time, usually up to 30 days, with exceptions. Bothwise asks OpenAI not to store responses for later retrieval, but OpenAI may still keep abuse-monitoring logs. Their own pages are the authority:
[OpenAI](https://developers.openai.com/api/docs/guides/your-data) and
[Anthropic](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data).

Don't enter anything you wouldn't share with those companies.
