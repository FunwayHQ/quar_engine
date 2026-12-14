# Evals of the ar-pages skill

Three cases, in the layout `claude plugin eval` reads: a Three.js page that
stands a cube on the floor, an A-Frame scene that puts a box on a table, and
a page that drives the engine by itself. Each writes into `site/` in its
workspace and fetches QUAR's files with get-quar.mjs, from GitHub, so a run
needs those grants:

    claude plugin eval plugins/quar --allow-tools Write Edit Bash "WebFetch(domain:raw.githubusercontent.com)" "WebFetch(domain:api.github.com)"

Results go to `results/`, which git ignores.
