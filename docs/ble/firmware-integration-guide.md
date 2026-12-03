# FIRMWARE BLE INTEGRATION GUIDE — SMART SWITCH

## 1. Firmware Requirements
Future MCU firmware (e.g., ESP32-S3 / nRF52) must implement:
1. Advertising primary service UUID `7b4c0001-8f2a-4c11-9d10-5a2e3f010000` with `SMART-SWITCH` or `sw_<id>` local name.
2. All 12 characteristics defined in [gatt-service-specification.md](./gatt-service-specification.md).
3. Chunk reassembly for `F|<tag>|<idx>|<total>|<slice>` payloads, CRC32 check, protocol version `v === 1` check, and replay deduplication on `cmdId`.
4. Constant-time `HMAC-SHA256` verification over `v:type:cmdId:deviceId:ts:nonce:crc32` using the provisioned BLE session key.
5. Local non-volatile persistence of `AUTOMATION_CONFIG_UPDATE` (`cfgVer` monotonic check; reject older `cfgVer`) and independent safety interlock enforcement before actuating the relay.
