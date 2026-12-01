---
'@b-jones-rfd/sp-rest-connect': patch
---

`PARSE` failures name their action

- **Every `PARSE` failure's `error` starts with `Error in <action>:`**, like every other failure. Before, messages such as `Results not in response` had no prefix.
- **A body that isn't JSON is no longer copied into `error`.** The message is `Response is not valid JSON`.
