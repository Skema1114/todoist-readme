const core = require("@actions/core");
const axios = require("axios");
const fs = require("fs");
const { spawnSync } = require("child_process");
const exec = require("./exec");

const TODOIST_API_KEY = core.getInput("TODOIST_API_KEY");

const README_FILE_PATH = "./README.md";

async function main() {
  try {
    const headers = { Authorization: `Bearer ${TODOIST_API_KEY}` };

    const [statsResponse, tasksResponse] = await Promise.all([
      axios.post("https://api.todoist.com/api/v1/sync", {
        sync_token: "*",
        resource_types: '["stats"]',
      }, { headers }),
      axios.get("https://api.todoist.com/api/v1/tasks", { headers, params: { limit: 1 } }),
    ]);

    const data = statsResponse.data.stats || statsResponse.data;
    const todayCount = data.days_items?.[0]?.total_completed || 0;
    const weekCount = data.week_items?.[0]?.total_completed || 0;
    const total = data.completed_count || 0;

    let pendingCount = 0;
    let cursor = null;
    do {
      const params = { limit: 200 };
      if (cursor) params.cursor = cursor;
      const res = await axios.get("https://api.todoist.com/api/v1/tasks", { headers, params });
      pendingCount += (res.data.results || []).length;
      cursor = res.data.next_cursor || null;
    } while (cursor);

    await updateReadme({ todayCount, weekCount, total, pendingCount });
  } catch (error) {
    console.error(error.response?.data || error.message);
    core.setFailed(error.message);
  }
}

async function updateReadme(stats) {
  const { todayCount, weekCount, total, pendingCount } = stats;

  const content = `
<img src="https://media.giphy.com/media/toPQKsvkZn12WROprz/giphy.gif" width="20"> Completei **${todayCount}** tarefas hoje;<br>
<img src="https://media.giphy.com/media/iVytKHg54kvEbSOyJe/giphy.gif" width="20"> Completei **${weekCount}** tarefas essa semana;<br>
<img src="https://media.giphy.com/media/fLfIiS0UhOh2ruaX0m/giphy.gif" width="20"> Completei **${total}** tarefas no total;<br>
<img src="https://media.giphy.com/media/pLdVWrcyYuDbA1gzRC/giphy.gif" width="20"> Tenho **${pendingCount}** tarefas pendentes;
`;

  const readme = fs.readFileSync(README_FILE_PATH, "utf8");

  const start = "<!-- TODO-IST:START -->";
  const end = "<!-- TODO-IST:END -->";

  const newReadme = readme.replace(new RegExp(`${start}[\\s\\S]*${end}`), `${start}\n${content}\n${end}`);

  if (newReadme === readme) {
    console.log("No changes to README.md, skipping commit.");
    return;
  }

  fs.writeFileSync(README_FILE_PATH, newReadme);

  await commitReadme();
}

async function commitReadme() {
  const committerUsername = "github-actions";
  const committerEmail = "github-actions@github.com";

  await exec("git", ["config", "--global", "user.email", committerEmail]);
  await exec("git", ["config", "--global", "user.name", committerUsername]);

  await exec("git", ["add", "README.md"]);

  const diffCheck = spawnSync("git", ["diff", "--cached", "--quiet"]);
  if (diffCheck.status === 0) {
    console.log("Nothing to commit, skipping push.");
    return;
  }

  await exec("git", ["commit", "-m", "Todoist stats updated"]);
  await exec("git", ["push"]);
}

main();
