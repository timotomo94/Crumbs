# Your own page fetcher (optional)

Crumbs runs in the browser, and a web page is not allowed to read other websites. So something has to fetch the recipe page for it. Out of the box that is a free public reader service. This folder holds a small fetcher of your own that Crumbs asks first, if you set it up.

Why bother:

- It returns the page exactly as the site serves it, including the recipe data, so the result is as good as it gets.
- The links you paste go through your own account instead of a third party.
- You don't depend on the public reader being up or within its rate limit.

What it can't do: sites that turn automated visitors away (a bot check) will usually turn this away as well. Crumbs then tries the public reader, and after that asks you to paste the recipe text.

## Set it up (about 5 minutes, free)

1. Create a free account at [dash.cloudflare.com](https://dash.cloudflare.com/).
2. Go to **Workers & Pages → Create → Worker**, give it a name such as `crumbs-fetch`, and deploy the placeholder.
3. Open the Worker, choose **Edit code**, replace everything with the contents of [`fetch-worker.js`](fetch-worker.js), and deploy.
4. Under **Settings → Variables and Secrets**, add a text variable `ALLOWED_ORIGINS` with the address your Crumbs runs on, for example `https://timotomo94.github.io`. Separate several with commas (add `http://localhost:8000` if you develop locally). The Worker refuses everyone else.
5. Copy the Worker's address (it looks like `https://crumbs-fetch.<your-name>.workers.dev`) into `fetchWorkerUrl` in [`config.js`](../config.js), commit, and let the site deploy.

The free plan allows 100,000 requests a day, far more than a recipe box needs.

## Nothing here is secret

This repository is public, so it helps to be clear about what is in it:

- **The Worker needs no API key, password or token.** There is nothing to protect and nothing to leak.
- **The Worker's address in `config.js` is public on purpose.** The app in every visitor's browser has to know it. Treat it like the site's own address.
- **Setting it up puts nothing in GitHub.** You paste the code into Cloudflare's dashboard yourself; no Cloudflare token or GitHub secret is involved.
- **Never put a key in `config.js` or anywhere else in this repository**, now or later. If Crumbs ever gets a feature that needs one (an AI rewrite, say), the key goes into the Worker as a Cloudflare *secret* (**Settings → Variables and Secrets → type "Secret"**). It then lives encrypted at Cloudflare, only the Worker can read it, and it never reaches the browser or this repository.

What `ALLOWED_ORIGINS` does and doesn't do: it stops other websites from using your Worker through their visitors' browsers. It does not stop someone who writes their own program and pretends to be your site. The worst they can do is fetch public web pages through your Worker and use up your free daily allowance; they can't reach anything private, and the free plan can't run up a bill. If that ever happens, add a rate limiting rule in Cloudflare or simply rename the Worker.

## What it does

`GET <worker>?url=<address of a recipe page>` fetches that page and returns its HTML with the headers a browser needs to read it. It only fetches public `http(s)` pages, identifies itself with its own User-Agent, stores nothing, and refuses pages over 3 MB.
