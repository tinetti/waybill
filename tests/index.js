// Entry point so `node --test tests/` works on every supported Node.
//
// Node 22 expands a directory argument and discovers `*.test.js` itself; Node 26 treats the
// argument as a file or glob and resolves a directory to its `index.js`. Importing each suite
// here satisfies both — it is not itself a test file, so default discovery never double-runs it.
import './bang-lines.test.js';
import './bay.test.js';
import './booking-swap.test.js';
import './bookings-overlay.test.js';
import './bookings.test.js';
import './brief.test.js';
import './cli.test.js';
import './commands.test.js';
import './doctor.test.js';
import './fleet-dash-age.test.js';
import './fleet-dash-agent.test.js';
import './fleet-dash-cmd.test.js';
import './fleet-dash-deps.test.js';
import './fleet-dash-live.test.js';
import './fleet-dash-model.test.js';
import './fleet-dash-perf.test.js';
import './fleet-dash-render.test.js';
import './fleet-dash-scan.test.js';
import './fleet-dash-signals.test.js';
import './fleet.test.js';
import './frontmatter.test.js';
import './guide.test.js';
import './help.test.js';
import './inference.test.js';
import './inspection-gitignore.test.js';
import './legs.test.js';
import './picker.test.js';
import './repo.test.js';
import './review.test.js';
import './waybill.test.js';
