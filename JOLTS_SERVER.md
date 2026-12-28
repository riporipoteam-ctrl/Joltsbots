# Run the jolts server free on GitHub Codespaces

1. On github.com open this repo, switch to branch `rakazo`, tap **Code → Codespaces → Create codespace on rakazo**.
2. Wait ~5–10 minutes. The server starts by itself (log: `/tmp/jolts-server.log`).
3. Your server address is `https://<codespace-name>-5173.app.github.dev` (shown in the Ports tab and at the end of the log, with a first-account sign-up link).
4. In the jolts app choose **Existing instance / custom server** and enter that address. Add your Gemini API key in the app's model settings.

Limits (GitHub free plan, no card): about 60 hours a month on a 2-core machine; the codespace stops after 30 minutes idle (raise to 4 hours in GitHub settings → Codespaces → Default idle timeout). Restart it from the same menu; your data stays.
