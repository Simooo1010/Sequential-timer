# Dependency and cost review

Status: research draft, 7 November 2026. This reviews public documentation, not the owner's account entitlements or a working deployment. No dependency, billing, account creation or production release is approved here. Terms and limits can change; recheck before setup.

| Candidate | Evidence and consequence | Status |
| --- | --- | --- |
| Vercel Hobby | [Terms](https://vercel.com/legal/terms) restrict Hobby to personal or non-commercial use. [Plan documentation](https://vercel.com/docs/plans) describes a free plan with limited resources. The stated non-commercial use is compatible in principle; verify account eligibility and quotas before setup. | Candidate; account and capacity not tested. |
| Firebase Spark, Auth and Firestore | [Spark](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans) needs no payment information for no-cost features; Cloud Functions require Blaze. [Firestore](https://firebase.google.com/docs/firestore/pricing) lists one free database per project, 1 GiB, 50,000 reads, 20,000 writes and 20,000 deletes per day. TTL deletion, managed backup and restore need billing. [Authentication](https://firebase.google.com/docs/auth/limits) has separate limits. | Candidate; test OAuth, security rules, quotas and deletion without billing. Do not rely on paid backup, TTL or Firebase Cloud Functions. |
| Next.js and Tauri | [Tauri's Next.js guide](https://tauri.app/start/frontend/nextjs/) describes its frontend integration. The desktop bundle requires a static frontend; remote authenticated HTTPS services must be designed separately. [Updater signatures](https://v2.tauri.app/plugin/updater/) protect updates and are separate from Windows publisher trust. | Candidate; desktop origin, OAuth, storage and update behavior need actual tests. |
| OpenRouter free route | [Free router documentation](https://openrouter.ai/docs/guides/routing/routers/free-router) describes no-charge inference but variable model selection, availability and rate limits. A user's account may also have paid options; prevent paid fallback and verify current account controls and privacy before use. | Candidate only; AI remains blocked until no-billing and security behavior is demonstrated. |
| Windows distribution | Microsoft says [Store MSIX signing](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) is provided by the Store and its [new developer onboarding](https://learn.microsoft.com/en-us/windows/apps/publish/partner-center/open-a-developer-account?tabs=individual) has no registration fee. Individual enrollment requires identity verification. [Tauri Store guidance](https://v2.tauri.app/distribute/microsoft-store/) must be checked against the chosen package format. | Promising free route, not verified for this account, app, region or package. Owner identity verification and Store certification are separate. Hold public Windows release until tested. |

**Correction, 7 November 2026:** the Windows distribution row above assumed that the Store signs the app. For Tauri this is wrong. The Tauri docs say Tauri creates only EXE and MSI installers, and the Store entry links to an installer hosted elsewhere that must be offline, self-updating and code signed. No free signing route is known. See `BUILD-READINESS.md` section 5. The owner decided on personal use and no public release.

## Required proof before the relevant feature

1. Record exact versions, licenses, approved resources, quotas, supported platforms and no-billing settings. Do not add a payment method or upgrade a service.
2. In an approved disposable environment, test web and Windows authentication, account linking, authorization, quota failures, deletion retries and actual retention. The owner must supply any identity verification and secrets through the provider's secure interface.
3. Verify the desktop static build and HTTPS API boundary, origin validation, token validation, request limits and key isolation. Obtain independent security review before production.
4. Test the free AI path with a restricted test account and confirm there is no paid fallback. If this cannot be established, leave AI unavailable and retain manual planning.
5. Verify Store enrollment and certification, package signing, download, install, update and preserved data on the real Windows device. Do not assume Store signing applies to a separately downloaded installer.

No account has been created and no live provider, device, billing or release test was performed as part of this review.
