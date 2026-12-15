/** Liste les clés du code sans traduction néerlandaise ou anglaise (JSON), et les traductions sans usage. */
import { codeKeys, unusedKeys } from "../app/i18n/keys";
import { nl } from "../app/i18n/nl";
import { en } from "../app/i18n/en";
const keys = codeKeys();
const missing = [...keys.keys()].filter((k) => !(k in nl) || !(k in en));
const only = process.argv[2];
const out = missing.filter((k) => !only || keys.get(k)!.includes(only));
console.log(JSON.stringify(out.map((k) => ({ k, f: keys.get(k) })), null, 1));
console.error(`${out.length} clés à traduire (${keys.size} au total)`);
const unused = unusedKeys(nl);
if (unused.length) console.error(`${unused.length} clés sans usage : ${JSON.stringify(unused)}`);
