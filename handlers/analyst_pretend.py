"""A stand-in for the model, for your own computer and the tests. It understands nothing and always does the same: look at
the tide gauges, then, if asked to show something, draw them. The queries and the dashboard are real, and go through
the same checks as a model's. A deployed stage never uses it."""
import time

SHOW = ("show", "plot", "map", "chart", "add", "draw", "dashboard")
LOOK = "SELECT name, state, latest_observed, latest_predicted, latest_anomaly, newestDataAt FROM tide_gauges ORDER BY latest_anomaly DESC"

QUERIES = [
    {"name": "gauges", "sql": "SELECT id, name, state, lat, lon, latest_observed, latest_anomaly, newestDataAt FROM tide_gauges"},
    {"name": "surge", "sql": "SELECT name, time, anomaly FROM tide_gauges_hourly WHERE name IN "
                             "('Charleston', 'Westport', 'La Push', 'Seattle') ORDER BY time"},
    {"name": "depths", "sql": "SELECT time, depth, avg(temperature) AS temperature FROM gliders_profiles WHERE id = 'la-push' "
                              "AND depth < 500 GROUP BY time, depth"},
]
CODE = """import { useState } from 'react';
import { Page, Grid, Panel, Stat, TimeSeries, Bars, Heatmap, CoastMap, Toggle, Note, pivot, fmt } from 'kit';

export default function Dashboard({ data }) {
  const [state, setState] = useState('Both');
  const gauges = data.gauges.filter((g) => state === 'Both' || g.state === state);
  const highest = [...gauges].sort((a, b) => b.latest_anomaly - a.latest_anomaly)[0];
  const names = [...new Set(data.surge.map((r) => r.name))];
  return (
    <Page title="Water levels along the coast" subtitle="Measured minus predicted tide, past 30 days"
      controls={<Toggle label="State" value={state} onChange={setState} options={['Both', 'WA', 'OR']} />}>
      <Grid min={200}>
        <Stat label="Farthest above the predicted tide" value={fmt.number(highest?.latest_anomaly, 2)} unit="m" note={highest?.name} />
        <Stat label="Gauges above the predicted tide" value={gauges.filter((g) => g.latest_anomaly > 0).length} note={`of ${gauges.length}`} />
        <Stat label="Newest reading" value={fmt.ago(highest?.newestDataAt)} note={fmt.dateTime(highest?.newestDataAt)} />
      </Grid>
      <Grid min={340}>
        <Panel title="Where water is higher than predicted" source="NOAA CO-OPS">
          <CoastMap points={gauges.map((g) => ({ lat: g.lat, lon: g.lon, value: g.latest_anomaly, label: g.name }))} scale="diverging" unit="m" />
        </Panel>
        <Panel title="Now, by gauge" source="NOAA CO-OPS">
          <Bars data={[...gauges].sort((a, b) => b.lat - a.lat)} x="name" y="latest_anomaly" unit="m" horizontal diverging height={460} />
        </Panel>
        <Panel title="The past month at four gauges" subtitle="Hourly" source="NOAA CO-OPS" wide>
          <TimeSeries data={pivot(data.surge, 'time', 'name', 'anomaly')} series={names.map((n) => ({ key: n, label: n }))} unit="m"
            levels={[{ y: 0, label: 'Predicted tide' }]} />
        </Panel>
        <Panel title="Temperature below the surface, La Push line" source="IOOS Glider DAC" wide>
          <Heatmap data={data.depths} y="depth" value="temperature" unit="°C" scale="thermal" reverseY yLabel="Depth (m)" />
        </Panel>
      </Grid>
      <Note>The predicted tide leaves out weather, so these differences are mostly wind and pressure. Readings are preliminary.</Note>
    </Page>
  );
}
"""


class PretendAnalyst:
    pause = 0.02

    def reply(self, _model, _system, messages, _tools, on_part):
        done = sum("toolResult" in block for message in messages for block in message["content"])
        asked = next(m["content"][0]["text"] for m in reversed(messages) if m["role"] == "user" and "text" in m["content"][0])
        drawing = any(word in asked.split("\n\n")[-1].lower() for word in SHOW)
        if done == 0:
            return self._say("I should look at the newest reading of every gauge first, and compare each with its predicted tide.",
                             "", ("query_data", {"purpose": "The newest reading at every tide gauge", "sql": LOOK}), on_part)
        if done == 1 and drawing:
            return self._say("There are twelve gauges on a coast that runs north to south, so a map and bars in the same order "
                             "suit them. The past month is a line for each gauge.", "", ("write_dashboard", {
                                 "title": "Water levels along the coast", "summary": "Map, bars and the past month",
                                 "queries": QUERIES, "code": CODE}), on_part)
        said = "(Pretend) The dashboard now shows the tide gauges on a map, side by side, and over the past month." if drawing else \
            "(Pretend) A stand-in answered this, not a model. On a deployed site, the answer comes from the data.\n\n" \
            "| Gauge | Above predicted |\n|---|---|\n| Example | 0.39 m |"
        return self._say("", said, None, on_part)

    def _say(self, thought, said, call, on_part):
        content = []
        for kind, text, block in (("thinking", thought, {"reasoningContent": {"reasoningText": {"text": thought, "signature": "s"}}}),
                                  ("text", said, {"text": said})):
            if text:
                for word in text.split(" "):
                    on_part(kind, word + " ")
                    time.sleep(self.pause)
                on_part("end", "")
                content.append(block)
        if call:
            on_part(call[0], "")
            time.sleep(self.pause * 40)
            content.append({"toolUse": {"toolUseId": f"t{len(call[0])}", "name": call[0], "input": call[1]}})
        return {"role": "assistant", "content": content}, "tool_use" if call else "end_turn", {"inputTokens": 0, "outputTokens": 0}
