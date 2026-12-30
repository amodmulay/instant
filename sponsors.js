// Edit this file to configure sponsors (splash screen + the band shown under the photo editor).
// id:   short stable id, used for reporting (never change it once a sponsor is live)
// logo: path to a local image in this folder (e.g. "sponsors/acme.svg") or a data: URI; "" shows the name as text.
//       (Remote logo URLs are blocked on purpose by the app's security policy.)
// link: true makes the logo tappable. The destination URL is stored server-side (sponsors table) so taps can be counted.
window.SPLASH = {
  seconds: 4,            // pressing Start sooner than this counts as "skipped" in reports (the splash stays until Start)
  position: 'bottom',    // 'top' or 'bottom'
  sponsors: [            // up to 4 are shown; with more, a random 4 are shown each visit so exposure is equal
    { id: 'sponsor-1', name: 'Your Brand', logo: '', link: false },
    { id: 'sponsor-2', name: 'Sponsor Two', logo: '', link: false },
    { id: 'sponsor-3', name: 'Sponsor Three', logo: '', link: false },
    { id: 'sponsor-4', name: 'Sponsor Four', logo: '', link: false },
  ],
};
