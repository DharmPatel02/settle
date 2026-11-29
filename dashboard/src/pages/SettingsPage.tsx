import { useState, type FormEvent } from "react";
import { Card } from "../components/ui";
import { saveSettings, useSettings } from "../lib/settings";

export function SettingsPage() {
  const settings = useSettings();
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [adminToken, setAdminToken] = useState(settings.adminToken);
  const [saved, setSaved] = useState(false);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    saveSettings({ apiKey: apiKey.trim(), adminToken: adminToken.trim() });
    setSaved(true);
  }

  return (
    <Card title="Settings">
      <p className="muted">
        Keys are kept in this browser's local storage and sent only to the Settle APIs. Create
        an API key with <code>python -m payments_api.create_api_client --name dashboard</code>{" "}
        (add <code>--admin</code> for the review queue).
      </p>
      <form onSubmit={onSubmit} className="form">
        <label>
          payments-api key (X-API-Key)
          <input
            type="password"
            value={apiKey}
            onChange={(event) => {
              setApiKey(event.target.value);
              setSaved(false);
            }}
            autoComplete="off"
          />
        </label>
        <label>
          webhook-service admin token (X-Admin-Token)
          <input
            type="password"
            value={adminToken}
            onChange={(event) => {
              setAdminToken(event.target.value);
              setSaved(false);
            }}
            autoComplete="off"
          />
        </label>
        <div className="row">
          <button type="submit">Save</button>
          {saved && <span className="muted">Saved.</span>}
        </div>
      </form>
    </Card>
  );
}
