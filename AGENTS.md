# RFE project instructions
- Implement every approved interface and change responsively for smartphones, tablets and desktop computers. Preserve functionality across device sizes; do not make a mobile-only site.
- Use mobile-first fluid layouts, no horizontal page scrolling at 320px, accessible text/labels, at least 44px touch targets, and 16px form inputs on touch devices. Test portrait and landscape layouts; preserve keyboard navigation.
- Before adding any new club functionality, discuss and agree on scope, permissions and design with Christian. Do not add a music/notation archive or passive-member access unless explicitly approved.
- Keep the members portal first on the public landing page and public projects such as Mission 100 below it. Preserve the desktop presentation workflow and its existing timing/audio.
- Run the responsive check for UI changes at 320, 390, 768, 1024 and 1440px widths. Tests must use synthetic accounts and mock API responses, not real member credentials.
- Do not expose administrator/service-role keys, member records or password material in public files, tests, or logs. All authorization stays server-side.
