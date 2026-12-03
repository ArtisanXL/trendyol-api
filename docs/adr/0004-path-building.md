# Path ids always go through one structural helper

Every id placed in a URL path is `encodeURIComponent`-ed, numeric ids are also checked against a digits-only regex, and write methods never concatenate ids into paths by hand. `new URL` resolves dot-segments, so an id such as `..` could otherwise escape the base path and hit another endpoint with the seller's credentials.
