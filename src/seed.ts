import "dotenv/config";
import { closeDb } from "./db.js";
import { refreshDemoData } from "./services/demo-data.js";

refreshDemoData()
  .then((result) => {
    if (result.skipped) console.log("Another refresh is running, so this one was skipped.");
    else if (!result.demoAccounts) console.log("Demo accounts not found. Run `npm run demo-users` in the client first.");
    console.log(`Seeded ${result.events} sample events and ${result.signups} sign-ups.`);
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(closeDb);
