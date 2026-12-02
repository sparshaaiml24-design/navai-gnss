<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep Python analysis/training in the standalone Flask service under backend; the website host cannot execute Python.
- Centralize Flask calls and typed contracts in src/lib/navai-api.ts; shared state must isolate demo data from dataset-scoped real results.
- Persist Python data under per-session opaque identifiers and validate ownership on every read/write; no application database is needed for this file-based version.
- Use chronological evaluation with training-only scaling and explicit sampling frequency; this prevents leakage and unsupported forecast timestamps.
- The local preview relays Flask requests through a development-only server route; production calls the configured external HTTPS API directly and never launches Python.
- Flask session-cookie reads run after browser hydration, not in SSR loaders; this preserves the Python session's dataset ownership boundary.
