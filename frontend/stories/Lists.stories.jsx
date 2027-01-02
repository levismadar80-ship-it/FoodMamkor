import { useState } from "react";
import { Button } from "@/components/ui";
import ComparisonTable from "@/components/ui/ComparisonTable";
import DataTable from "@/components/ui/DataTable";
import ListDivider from "@/components/ui/ListDivider";
import ListFirstLoad from "@/components/ui/ListFirstLoad";
import ListLoadError from "@/components/ui/ListLoadError";
import { SkeletonList } from "@/components/Skeleton";
import SortSelect from "@/components/ui/SortSelect";
import Timeline, { TimelineStep } from "@/components/ui/Timeline";
import { Rows } from "./_rows";

export default { title: "Lists and tables" };
const COLUMNS = ["מספר", "לקוח", "סכום"];
const ORDERS = [["1041", "רות לוי", "₪120"], ["1042", "משפחת בן־דוד מזכרון יעקב", "₪1,480"]];
/** @param {string[][]} rows */
const body = (rows) => <tbody>{rows.map((cells) => <tr key={cells[0]}>{cells.map((cell, i) => <td key={cell} data-label={COLUMNS[i]}>{cell}</td>)}</tr>)}</tbody>;
const noOrders = <tbody><tr><td colSpan={3} className="px-4 py-3">אין הזמנות</td></tr></tbody>;

export const Tables = {
  render: () => (
    <Rows states={{
      many: <DataTable columns={COLUMNS} className="table-stack">{body(ORDERS)}</DataTable>,
      one: <DataTable columns={COLUMNS} className="table-stack">{body(ORDERS.slice(0, 1))}</DataTable>,
      none: <DataTable columns={COLUMNS}>{noOrders}</DataTable>,
      compact: <DataTable columns={COLUMNS} compact className="table-stack">{body(ORDERS)}</DataTable>,
      "without a box": <DataTable columns={COLUMNS} framed={false} className="table-stack">{body(ORDERS)}</DataTable>,
      comparison: (
        <>
          <span id="story-compare" hidden>השוואה</span>
          <ComparisonTable
            labelledBy="story-compare"
            stronger="חזק יותר"
            columns={{ topic: "נושא", other: "אתר עצמאי", ours: "מהמקור" }}
            rows={[
              { key: "price", topic: "עלות", other: "תשלום חודשי", ours: "עמוד בסיסי חינם", wins: "ours" },
              { key: "design", topic: "עיצוב", other: "חופשי לגמרי", ours: "אחיד", wins: "other" },
              { key: "orders", topic: "הזמנות", other: "יש", ours: "יש", wins: null },
            ]}
          />
        </>
      ),
    }} />
  ),
};
export const BeforeAnAnswer = {
  render: () => (
    <Rows states={{
      loading: <ListFirstLoad failed={false} onRetry={() => {}} testId="story-first"><SkeletonList label="ההזמנות נטענות" /></ListFirstLoad>,
      "first load failed": <ListFirstLoad failed onRetry={() => {}} testId="story-first-failed"><span /></ListFirstLoad>,
      "did not load": <ListLoadError message="לא הצלחנו לטעון את ההזמנות" onRetry={() => {}} testId="story-error" />,
      "did not load, start": <ListLoadError message="לא הצלחנו לטעון את ההזמנות" onRetry={() => {}} testId="story-error-start" align="start" />,
      "did not load, inline": <ListLoadError message="לא הצלחנו לטעון את ההזמנות" onRetry={() => {}} testId="story-error-inline" inline />,
      "did not load, nothing to press": <ListLoadError message="לא הצלחנו לטעון את ההזמנות" testId="story-error-only" inline />,
    }} />
  ),
};

function Sorted() {
  const [by, setBy] = useState("near");
  return (
    <SortSelect label="מיון:" aria-label="מיון" value={by} onChange={(/** @type {any} */ e) => setBy(e.target.value)}>
      <option value="near">הכי קרוב</option>
      <option value="new">חדשים</option>
    </SortSelect>
  );
}
export const OrderOfThings = {
  render: () => (
    <Rows states={{
      sort: <Sorted />,
      divider: <ListDivider>ינואר</ListDivider>,
      "divider with a year": <ListDivider as="h3" aside="2027">ינואר</ListDivider>,
      timeline: (
        <Timeline>
          <TimelineStep title="ההזמנה נשלחה">ביום שלישי</TimelineStep>
          <TimelineStep title="אפשר גם לבטל" side><Button variant="text" size="sm">ביטול</Button></TimelineStep>
          <TimelineStep title="בית העסק אישר" />
        </Timeline>
      ),
      "timeline, one step": <Timeline><TimelineStep title="ההזמנה נשלחה" /></Timeline>,
    }} />
  ),
};
