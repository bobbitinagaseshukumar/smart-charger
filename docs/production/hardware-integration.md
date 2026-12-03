# Physical Hardware Integration & Safety Validation Checklist

> [!CAUTION]
> Software tests NEVER constitute electrical safety certification. Qualified hardware engineering review, thermal load chamber validation, and applicable regulatory compliance testing (e.g., UL/CE/FCC/BIS) are mandatory before commercial distribution.

## 1. Critical Electrical Safety Requirements

- **Independent Hardware Protection:** Overcurrent, short-circuit, surge, and overtemperature shutoffs must operate in hardware / embedded watchdog firmware independently of mobile apps or cloud connectivity.
- **USB-C Power Delivery & Switching:** Do NOT assume an unrated mechanical relay switching VBUS handles USB-C PD contract negotiation safely; use appropriately rated MOSFET/solid-state load switches or USB-C PD controller IC + isolated sensing (`INA219`/`INA226` or equivalent).
- **Mains Isolation:** Do NOT probe or test mains-voltage AC circuits on exposed prototypes without GFCI/RCD isolation, galvanic isolation barriers, and rated enclosures.

## 2. Physical Hardware Integration Checklist (All Items UNVERIFIED Pending Physical Bench Rig)

| Category | Requirement | Status |
|---|---|---|
| Power Input / Output | Regulated AC-DC or DC-DC PD supply with USB-A / USB-C load stage | `UNVERIFIED — Hardware Needed` |
| Relay / Switch Stage | MOSFET or rated relay defaulting `OFF` on cold boot & brownout | `UNVERIFIED — Hardware Needed` |
| Sensing & Telemetry | Calibrated output Voltage (V), Current (A), and MCU/FET Temperature (°C) | `UNVERIFIED — Hardware Needed` |
| Electrical Protection | Hardware fuse, TVS/OVP, OCP, and short-circuit trip verification | `UNVERIFIED — Hardware Needed` |
| Watchdog & Recovery | Hardware WDT reset recovery + physical manual override/reset button | `UNVERIFIED — Hardware Needed` |
| RF & BLE Stability | 2.4 GHz BLE + Wi-Fi station coexistence under charging load | `UNVERIFIED — Hardware Needed` |
