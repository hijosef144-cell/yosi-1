# Self-hosted fonts: origin, licenses, checksums

Retrieved 2026-12-02. Fonts: **Heebo** and **Frank Ruhl Libre**, both under the SIL Open Font License 1.1 (full texts in this folder). The woff2 files are the ones Google Fonts serves for the stylesheet the pages used to request (`https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@500;700;900&family=Heebo:wght@400;500;700&display=swap`, requested with a current Chrome user agent), copied unchanged, so rendering is identical. Each file is a variable font subset (one file per script block); the rules in `../fonts.css` carry the original `unicode-range`, so a page downloads only the subsets whose characters it uses.

## Font files
| file | family | subset | origin | bytes | sha256 |
|---|---|---|---|---|---|
| frank-ruhl-libre-hebrew.woff2 | Frank Ruhl Libre | hebrew | https://fonts.gstatic.com/s/frankruhllibre/v23/j8_w6_fAw7jrcalD7oKYNX0QfAnPW7Ll4ajn.woff2 | 18748 | acdf9ed0a3fc287df8401d796892c1f72118f291e510e38328396f48e200b08c |
| frank-ruhl-libre-latin-ext.woff2 | Frank Ruhl Libre | latin-ext | https://fonts.gstatic.com/s/frankruhllibre/v23/j8_w6_fAw7jrcalD7oKYNX0QfAnPW77l4ajn.woff2 | 20932 | 0ec100915c6f4ad2a4eea9d04381d24e660564508d70237067aa5b80349b8c7f |
| frank-ruhl-libre-latin.woff2 | Frank Ruhl Libre | latin | https://fonts.gstatic.com/s/frankruhllibre/v23/j8_w6_fAw7jrcalD7oKYNX0QfAnPW7Dl4Q.woff2 | 44332 | b8081e5e9acd530df59ef062f9274e201569b94c9bfa6881950f3eb259d7b375 |
| heebo-hebrew.woff2 | Heebo | hebrew | https://fonts.gstatic.com/s/heebo/v28/NGS6v5_NC0k9P9H0TbFzsQ.woff2 | 12036 | f1f7cfaef59431c7b391df81fb05520273303840bbe917213a2ab9f41b839675 |
| heebo-math.woff2 | Heebo | math | https://fonts.gstatic.com/s/heebo/v28/NGS6v5_NC0k9P9GKTbFzsQ.woff2 | 23740 | 75dd1921c5eb014d83b32b864ea8d2f10f595ab5b25b166d06391fde1cc84cd1 |
| heebo-symbols.woff2 | Heebo | symbols | https://fonts.gstatic.com/s/heebo/v28/NGS6v5_NC0k9P9GYTbFzsQ.woff2 | 14192 | 2fd251daf4ac2cc74a06acdb3d3c1037003a09b55709a60ea8e0bc7883721b3d |
| heebo-latin-ext.woff2 | Heebo | latin-ext | https://fonts.gstatic.com/s/heebo/v28/NGS6v5_NC0k9P9H4TbFzsQ.woff2 | 14748 | dd3af41d4eac7f8b09b12d8d4a4bbf7ae13b0ff812560722d1a1d7c2077e02ea |
| heebo-latin.woff2 | Heebo | latin | https://fonts.gstatic.com/s/heebo/v28/NGS6v5_NC0k9P9H2TbE.woff2 | 30116 | 50dae2e12dae22c920388023e35aaebcd1e1d27bbe915c83d64210377e083e60 |

## License texts
| file | family | origin | bytes | sha256 |
|---|---|---|---|---|
| OFL-Heebo.txt | Heebo | https://raw.githubusercontent.com/google/fonts/main/ofl/heebo/OFL.txt | 4474 | 866747cbccae229433e946b90fcfc457b81c33ac89e593855770851354f9e6c3 |
| OFL-FrankRuhlLibre.txt | Frank Ruhl Libre | https://raw.githubusercontent.com/google/fonts/main/ofl/frankruhllibre/OFL.txt | 4502 | 4e9720b2544d946737e7dfe0027a62c23c7247f0144f08bc437cdcc2e6a7d828 |

Total font bytes: 178844. To update: fetch the stylesheet again, download the files it lists, regenerate `../fonts.css` and this table.

**Caching:** the files are served with a one-year immutable cache header (netlify.toml). If a font file ever changes, give it a new name and update fonts.css, otherwise returning visitors keep the old copy.
