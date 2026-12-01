---
'@b-jones-rfd/sp-rest-connect': patch
---

Actions no longer reject or throw on bad input

- **Every action resolves to a `Result`.** Calling an action with `null` options, a wrongly typed parameter, or a `retryOn` that throws now gives a `Failure` instead of a rejected promise. `getAllListContents` and `getAllFolderContents` no longer throw synchronously, and `iterateListContents` and `iterateFolderContents` yield a `Failure` page.
