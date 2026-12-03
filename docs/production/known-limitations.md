# Known System Limitations & Boundaries

1. **Physical Firmware Not Included:** Embedded C/C++ firmware (`firmware/`) is outside this TypeScript/SQL software monorepo and must implement `docs/ble/` and `docs/cloud-connectivity/firmware-cloud-contract.md`.
2. **Physical Electrical Safety Validation Needed:** Relay/MOSFET switching behavior under USB-C PD negotiation, inrush current, short-circuit, and thermal derating remain unverified without physical bench hardware and accredited compliance certification.
3. **Live Cloud Services Not Yet Provisioned:** Live Supabase database execution (`supabase db push`), Render Web Service deployment, Vercel static deployment, and physical Expo Push notifications (FCMv1/APNs) require account secrets configuration.
4. **OS Background Execution Constraints:** Mobile battery reporting (`expo-battery`) can be throttled by Android Doze / iOS background limits; controller automation safety (`stale_telemetry_cutoff_sec = 900s`, `max_continuous_on_sec = 14400s`, boot `OFF`) never relies on background phone wakeups.
5. **Energy Estimates vs Battery Stored Energy:** Trapezoidal integration estimates USB/output electrical energy (`Wh (estimated)`), not net lithium-ion battery charge stored after charger efficiency losses.
6. **Single-Instance WebSocket Scaling:** Render `websocketGateway` stores live sockets in process memory; scaling horizontally beyond one backend container requires enabling shared Redis Pub/Sub or `MQTT_BROKER_URL`.
