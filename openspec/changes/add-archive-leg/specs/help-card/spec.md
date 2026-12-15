## MODIFIED Requirements

### Requirement: The route is generated from the leg model and the bookings in force

The route section SHALL list every leg in the leg model, in route order, with its 1-based position.
Each leg's row SHALL show three things:

- the leg's id;
- its carrier: the command named by the booking in force for that leg, reproduced verbatim;
- what stamps it, resolved by the first of these rules that applies:
  1. A leg with a fixed phrase shows that phrase:
     - `bay` shows `bay exists`;
     - `archive` shows `change archived`;
     - `review` shows `request open`;
     - `cleanup` shows `merged, bay gone`.
  2. A leg whose progress is counted from task checkboxes shows `all tasks ticked`.
  3. A leg whose booking stamps by path shows the final segment of that path glob.
  4. Any other leg shows `repo state`.

Adding a leg to the leg model, or rebooking a leg, SHALL change the page with no edit to the page's
own source, apart from giving a new leg a fixed phrase. Column widths SHALL be computed from the
rows being rendered.

#### Scenario: Every leg, in order
- **WHEN** the page is rendered
- **THEN** every leg id in the leg model appears in the route, in the leg model's order

#### Scenario: A rebooked carrier
- **WHEN** an overlay rebooks the `execute` leg to a different command
- **THEN** the `execute` row shows the overlay's command, not the built-in one

#### Scenario: Stamp phrases for the shipped route
- **WHEN** the page is rendered with the built-in bookings
- **THEN** `bay` shows `bay exists`, `ideate` shows `contract.md`, `specify` shows `tasks.md`,
  `execute` shows `all tasks ticked`, `archive` shows `change archived`, `review` shows
  `request open`, and `cleanup` shows `merged, bay gone`

#### Scenario: The archive row is distinct from the specify row
- **WHEN** the page is rendered with the built-in bookings
- **THEN** the `archive` row's stamp is not `tasks.md`, even though its booking stamps by a path
  ending in `tasks.md`
