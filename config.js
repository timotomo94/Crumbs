// Public runtime config. Nothing secret belongs here: this file is served to every visitor.
//
// fetchWorkerUrl: address of your own page fetcher (see worker/README.md), for example
//   'https://crumbs-fetch.<your-name>.workers.dev'. Empty means: use the public reader only.
// publicReader:   set to false to never send links to the public reader (r.jina.ai).
window.CRUMBS_CONFIG = {
  fetchWorkerUrl: '',
  publicReader: true,
};
