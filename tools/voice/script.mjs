// Writes every line that anyone can say as JSON, for record.py: node tools/voice/script.mjs > lines.json
import { PEOPLE, everything } from '../../src/life/lines.js';
process.stdout.write(JSON.stringify({ people: PEOPLE.map(a => ({ id: a.id, kid: !!a.kid, sex: a.look[0], old: /old/.test(a.look[1]) })), lines: everything() }));
