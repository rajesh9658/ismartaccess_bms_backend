# Device Template & Tag Catalog Seed Review

> **Review Document**: Catalog extension to 23 system templates on `bms_test_db`.
> Generated on: 2026-10-13T12:12:29.759Z

---

## 1. Summary Statistics

- **Total System Templates**: 23
- **Total Canonical Tags**: 412
- **Total Mapped Parameter Aliases**: 692
- **Total DeviceTemplateTag Bindings**: 669
- **Total Merged-Key Groups (Convergent Aliases)**: 126
- **Total Documented Unmapped Parameters**: 41

### Per-Template Distinct Keys vs Bindings vs Alias Rows

| Template Code | Device Category | Bound Tags (`DeviceTemplateTag`) | Distinct Canonical Keys | Alias Rows (`TagAlias`) |
| :--- | :--- | :---: | :---: | :---: |
| **AC** | `AC` | 39 | 39 | 39 |
| **AG_TANK** | `AG_TANK` | 10 | 10 | 10 |
| **AQI_SENSOR** | `AQI_SENSOR` | 16 | 16 | 16 |
| **BREAKER** | `BREAKER` | 8 | 8 | 8 |
| **DG_SET** | `GENERATOR` | 52 | 52 | 60 |
| **FIRE_SYSTEM** | `FIRE_PUMP` | 16 | 14 | 14 |
| **GENERIC** | `OTHER` | 5 | 5 | 5 |
| **HVAC** | `HVAC_CHILLER` | 35 | 35 | 35 |
| **INVERTER** | `INVERTER` | 69 | 69 | 71 |
| **LIFT** | `LIFT` | 7 | 7 | 7 |
| **LIGHTING** | `LIGHTING` | 6 | 6 | 6 |
| **LT_PANEL** | `LT_PANEL` | 20 | 20 | 20 |
| **MAIN_ENERGY_METER** | `MAIN_ENERGY_METER` | 37 | 37 | 39 |
| **MOTOR** | `OTHER` | 25 | 25 | 25 |
| **PUMP** | `PUMP` | 28 | 28 | 28 |
| **SOLAR_SYSTEM** | `SOLAR_SYSTEM` | 81 | 81 | 83 |
| **SUB_ENERGY_METER** | `SUB_ENERGY_METER` | 36 | 36 | 41 |
| **TRANSFORMER** | `OTHER` | 14 | 14 | 14 |
| **UG_TANK** | `UG_TANK` | 26 | 26 | 26 |
| **UPS** | `UPS` | 88 | 88 | 93 |
| **VALVE** | `VALVE` | 8 | 8 | 8 |
| **VRV** | `VRV` | 22 | 22 | 22 |
| **WATER_MANAGEMENT** | `PUMP` | 21 | 21 | 22 |
| **TOTAL** | — | **669** | — | **692** |

---

## 2. Full Unmapped Parameters List (41 Parameters)

These parameters from `docs/deviceTemplates.js` were intentionally left unmapped due to ambiguous definitions, multi-unit formats, calendar/maintenance dates, or erroneous inclusion.

| # | Template Code | Source Parameter Name | Reason / Technical Justification |
| :---: | :--- | :--- | :--- |
| 1 | `DG_SET` | **Phase-to-Neutral Voltage** | Ambiguous un-phased voltage; phase-specific L1/L2/L3 or average ln_avg are explicitly mapped |
| 2 | `DG_SET` | **Maximum Demand (kW)** | Multi-unit / composite demand calculation, not raw physical telemetry |
| 3 | `DG_SET` | **Oil Pressure (Bar)** | Multi-unit source parameter without fixed engineering scale |
| 4 | `AG_TANK` | **LOWER LIMITS** | Static configuration threshold, not telemetry |
| 5 | `AG_TANK` | **UPPER LIMITS** | Static configuration threshold, not telemetry |
| 6 | `UG_TANK` | **LOWER LIMITS** | Static configuration threshold, not telemetry |
| 7 | `UG_TANK` | **UPPER LIMITS** | Static configuration threshold, not telemetry |
| 8 | `UG_TANK` | **AUTO SETTING** | Ambiguous configuration setting object |
| 9 | `UG_TANK` | **MANUAL SETTING** | Ambiguous configuration setting object |
| 10 | `PUMP` | **Pump Health** | Subjective composite health score, not telemetry |
| 11 | `PUMP` | **Speed Control** | Ambiguous control setting without data shape |
| 12 | `PUMP` | **Duty / Standby Selection** | Multi-pump orchestration setting, not telemetry |
| 13 | `PUMP` | **Pump Scheduling** | Calendar scheduling object, not telemetry |
| 14 | `VALVE` | **Command Status** | Ambiguous handshake parameter without definition |
| 15 | `GENERIC` | **Operational Value** | Ambiguous untyped multi-unit placeholder |
| 16 | `AC` | **Current** | Duplicate un-phased generic current, superseded by Average Current and L1-L3 |
| 17 | `AC` | **Voltage** | Duplicate un-phased generic voltage, superseded by Avg Voltage and phase voltages |
| 18 | `AC` | **Power** | Duplicate generic power, superseded by Power Consumption and kW-R/Y/B |
| 19 | `AC` | **Schedule** | Calendar scheduling object, not telemetry |
| 20 | `AC` | **Temp** | Ambiguous duplicate temperature without sensor position |
| 21 | `AC` | **state** | Ambiguous untyped generic state field |
| 22 | `AC` | **Value** | Ambiguous generic placeholder |
| 23 | `SOLAR_SYSTEM` | **LOW_BALANCE_CUT** | Prepaid sub-meter tariff feature erroneously appended to solar template |
| 24 | `SOLAR_SYSTEM` | **OVERLOAD_TRIP** | Prepaid meter breaker trip feature erroneously appended to solar template |
| 25 | `SOLAR_SYSTEM` | **OVERLOAD_LIMIT_REACHED** | Prepaid meter feature |
| 26 | `SOLAR_SYSTEM` | **FORCE_OFF** | Prepaid meter actuator command |
| 27 | `SOLAR_SYSTEM` | **METER_SRNO** | Static meter hardware serial number metadata |
| 28 | `SOLAR_SYSTEM` | **NO_OF_OVERLOAD_CHECK** | Prepaid meter counter |
| 29 | `SOLAR_SYSTEM` | **EB_TARIFF** | Prepaid meter billing tariff |
| 30 | `SOLAR_SYSTEM` | **DG_TARIFF** | Prepaid meter billing tariff |
| 31 | `SOLAR_SYSTEM` | **EB_R_LOAD_SET** | Prepaid meter threshold configuration |
| 32 | `SOLAR_SYSTEM` | **EB_Y_LOAD_SET** | Prepaid meter threshold configuration |
| 33 | `SOLAR_SYSTEM` | **EB_B_LOAD_SET** | Prepaid meter threshold configuration |
| 34 | `SOLAR_SYSTEM` | **DG_R_LOAD_SET** | Prepaid meter threshold configuration |
| 35 | `SOLAR_SYSTEM` | **DG_Y_LOAD_SET** | Prepaid meter threshold configuration |
| 36 | `SOLAR_SYSTEM` | **DG_B_LOAD_SET** | Prepaid meter threshold configuration |
| 37 | `INVERTER` | **Speed (RPM)** | Ambiguous speed in solar inverter context without coupled motor |
| 38 | `INVERTER` | **Firmware Version** | Static metadata string, not telemetry |
| 39 | `UPS` | **Battery Replacement Date** | Static calendar date metadata, not telemetry |
| 40 | `UPS` | **Next Battery Test Date** | Static calendar date metadata, not telemetry |
| 41 | `UPS` | **Firmware Version** | Static firmware version metadata, not telemetry |

---

## 3. Merged-Key Groups (126 Canonical Keys with Convergent Aliases)

These canonical keys represent shared physical measurements reused across multiple templates or parameter variations.

### 1. `elec_current_avg` (Average 3-Phase Current) — 14 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `DG_SET` | Phase Current (A Amperes) | `dg_phase_current_a_amperes` |
| `MAIN_ENERGY_METER` | Avg Current (A) | `main_avg_current` |
| `UG_TANK` | OUTPUT CURRENT | `ug_tank_output_current` |
| `PUMP` | Current | `pump_current_a` |
| `BREAKER` | Current | `breaker_current_a` |
| `HVAC` | Current | `hvac_current` |
| `AC` | Average Current | `ac_average_current` |
| `SOLAR_SYSTEM` | AC Output Current (A) | `solar_ac_output_current_a` |
| `SOLAR_SYSTEM` | AVERAGE_CURRENT | `solar_average_current` |
| `INVERTER` | Output Current (A) | `inverter_output_current_a` |
| `INVERTER` | Phase Current (A) | `inverter_phase_current_a` |
| `UPS` | Output Current (A) | `ups_output_current_a_1` |
| `UPS` | Output Current (A) | `ups_output_current_a_2` |
| `UPS` | Phase Current (A) | `ups_phase_current_a` |

### 2. `runtime_hours` (Accumulated Equipment Runtime Hours) — 14 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Runtime | `wm_runtime_hours` |
| `MOTOR` | Runtime | `motor_runtime_hours` |
| `TRANSFORMER` | Runtime | `transformer_runtime_hours` |
| `FIRE_SYSTEM` | Runtime | `fire_runtime_hours` |
| `VRV` | Runtime | `vrv_runtime_hours` |
| `PUMP` | Runtime | `pump_runtime_hours` |
| `LIFT` | Runtime | `lift_runtime_hours` |
| `GENERIC` | Runtime | `generic_runtime_hours` |
| `HVAC` | Runtime | `hvac_runtime_hours` |
| `AC` | Runtime | `ac_runtime_hours` |
| `INVERTER` | Runtime (Hours) | `inverter_runtime_hours` |
| `INVERTER` | Total Operating Hours | `inverter_total_operating_hours` |
| `UPS` | Runtime (Hours) | `ups_runtime_hours` |
| `UPS` | Total Operating Hours | `ups_total_operating_hours` |

### 3. `elec_active_power_kw` (Total Active Power) — 13 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | Active Power | `motor_active_power` |
| `DG_SET` | Active Power (kW Kilowatt) | `dg_active_power_kw` |
| `DG_SET` | Total Active Power (kW / Total Watts) | `dg_total_active_power_kw_total_watts` |
| `TRANSFORMER` | Active Power | `transformer_active_power` |
| `SUB_ENERGY_METER` | Total KW (Active Power - kW) | `sub_total_kw` |
| `MAIN_ENERGY_METER` | Total KW (Active Power - kW) | `main_total_kw` |
| `UG_TANK` | OUTPUT POWER | `ug_tank_output_power` |
| `PUMP` | Power | `pump_power_kw` |
| `HVAC` | Power | `hvac_power` |
| `AC` | Power Consumption | `ac_power_consumption_kw` |
| `SOLAR_SYSTEM` | AC Output Power (kW) | `solar_ac_output_power_kw` |
| `INVERTER` | Output Power (kW) | `inverter_output_power_kw` |
| `UPS` | Output Power (kW) | `ups_output_power_kw` |

### 4. `elec_frequency` (AC Electrical Frequency) — 11 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Frequency | `wm_frequency` |
| `MOTOR` | Frequency | `motor_frequency` |
| `DG_SET` | Electrical Frequency (Hz Hertz) | `dg_electrical_frequency` |
| `DG_SET` | Frequency (R Phase - Hz) | `dg_frequency_r_phase_hz` |
| `LT_PANEL` | Frequency | `lt_frequency` |
| `TRANSFORMER` | Frequency | `transformer_frequency` |
| `SUB_ENERGY_METER` | Frequency (Hz - Hertz) | `sub_frequency` |
| `MAIN_ENERGY_METER` | Frequency (Hz - Hertz) | `main_frequency` |
| `SOLAR_SYSTEM` | AC Output Frequency (Hz) | `solar_ac_output_frequency_hz` |
| `INVERTER` | Output Frequency (Hz) | `inverter_output_frequency_hz` |
| `UPS` | Output Frequency (Hz) | `ups_output_frequency_hz` |

### 5. `elec_power_factor_avg` (Average Power Factor) — 11 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | Power Factor | `motor_power_factor` |
| `DG_SET` | Power Factor (PF 0.00-1.00) | `dg_power_factor` |
| `DG_SET` | Generator Average Power Factor (PF) | `dg_generator_average_power_factor_pf` |
| `LT_PANEL` | Power Factor | `lt_power_factor` |
| `TRANSFORMER` | Power Factor | `transformer_power_factor` |
| `SUB_ENERGY_METER` | PF (Power Factor) | `sub_pf` |
| `MAIN_ENERGY_METER` | PF (Power Factor) | `main_pf` |
| `MAIN_ENERGY_METER` | Avg PF (Average Power Factor) | `main_avg_pf` |
| `SOLAR_SYSTEM` | Power Factor (PF) | `solar_power_factor_pf` |
| `INVERTER` | Power Factor (PF) | `inverter_power_factor_pf` |
| `UPS` | Output Power Factor (PF) | `ups_output_power_factor_pf` |

### 6. `elec_apparent_power_kva` (Total Apparent Power) — 10 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `DG_SET` | Apparent Power (kVA Kilovolt-Ampere) | `dg_apparent_power_kva` |
| `DG_SET` | Total Apparent Power (kVA / Total VA) | `dg_total_apparent_power_kva_total_va` |
| `LT_PANEL` | Incoming Apparent Power | `lt_incoming_apparent_power` |
| `TRANSFORMER` | Apparent Power | `transformer_apparent_power` |
| `SUB_ENERGY_METER` | Total KVA (Apparent Power - kVA) | `sub_total_kva` |
| `MAIN_ENERGY_METER` | S (Apparent Power - kVA) | `main_s_apparent_power_kva` |
| `MAIN_ENERGY_METER` | Total KVA (Apparent Power - kVA) | `main_total_kva` |
| `SOLAR_SYSTEM` | Apparent Power (kVA) | `solar_apparent_power_kva` |
| `INVERTER` | Apparent Power (kVA) | `inverter_apparent_power_kva` |
| `UPS` | Output Apparent Power (kVA) | `ups_output_apparent_power_kva` |

### 7. `elec_reactive_power_kvar` (Total Reactive Power) — 10 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | Reactive Power | `motor_reactive_power` |
| `DG_SET` | Reactive Power (kVAr Reactive Power) | `dg_reactive_power_kvar` |
| `DG_SET` | Total Reactive Power (kVAr / Total Var) | `dg_total_reactive_power_kvar_total_var` |
| `LT_PANEL` | Incoming Reactive Power | `lt_incoming_reactive_power` |
| `TRANSFORMER` | Reactive Power | `transformer_reactive_power` |
| `SUB_ENERGY_METER` | Reactive Power (kVAR - Reactive Power) | `sub_reactive_power_kvar` |
| `MAIN_ENERGY_METER` | Reactive Power (kVAR - Reactive Power) | `main_reactive_power_kvar` |
| `SOLAR_SYSTEM` | Reactive Power (kVAR) | `solar_reactive_power_kvar` |
| `INVERTER` | Reactive Power (kVAR) | `inverter_reactive_power_kvar` |
| `UPS` | Output Reactive Power (kVAR) | `ups_output_reactive_power_kvar` |

### 8. `elec_voltage_ll_avg` (Average Line-to-Line Voltage) — 10 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `DG_SET` | Line Voltage (V Volts) | `dg_line_voltage_v_volts` |
| `MAIN_ENERGY_METER` | Avg Voltage L-L (V) | `main_avg_voltage_ll` |
| `UG_TANK` | OUTPUT VOLTAGE | `ug_tank_output_voltage` |
| `PUMP` | Voltage | `pump_voltage_v` |
| `BREAKER` | Voltage | `breaker_voltage_v` |
| `AC` | Avg. Voltage L-L | `ac_avg_voltage_ll` |
| `SOLAR_SYSTEM` | AC Output Voltage (V) | `solar_ac_output_voltage_v` |
| `SOLAR_SYSTEM` | AVG_VOLTAGE_L_L | `solar_avg_voltage_l_l` |
| `INVERTER` | Output Voltage (V) | `inverter_output_voltage_v` |
| `UPS` | Output Voltage (V) | `ups_output_voltage_v` |

### 9. `elec_kwh_active` (Active Energy Consumption Total / Import) — 9 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | kWh (Active Energy - Kilowatt Hour) | `sub_kwh_active_energy` |
| `MAIN_ENERGY_METER` | EP (Active Energy - kWh) | `main_ep_active_energy_kwh` |
| `PUMP` | Energy Consumption | `pump_energy_consumption_kwh` |
| `LIGHTING` | Energy Consumption | `lighting_energy_consumption_kwh` |
| `HVAC` | Energy Consumption | `hvac_energy_consumption` |
| `AC` | Energy Consumption | `ac_energy_consumption_kwh` |
| `INVERTER` | Energy Consumption (kWh) | `inverter_energy_consumption_kwh` |
| `UPS` | Daily Energy Consumption (kWh) | `ups_daily_energy_consumption_kwh` |
| `UPS` | Total Energy Consumption (kWh) | `ups_total_energy_consumption_kwh` |

### 10. `elec_current_l1` (Current Phase 1 (R)) — 8 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `DG_SET` | Phase L1 Current (A L1) | `dg_phase_l1_current_a_l1` |
| `LT_PANEL` | Phase Current R | `lt_phase_current_r` |
| `SUB_ENERGY_METER` | R Current (A) | `sub_r_current` |
| `MAIN_ENERGY_METER` | R-Current (A) | `main_r_current` |
| `AC` | Current L1 | `ac_current_l1` |
| `SOLAR_SYSTEM` | CURRENT_L1 | `solar_current_l1` |
| `INVERTER` | R-Phase Current (A) | `inverter_r_phase_current_a` |
| `UPS` | R-Phase Current (A) | `ups_r_phase_current_a` |

### 11. `elec_current_l2` (Current Phase 2 (Y)) — 8 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `DG_SET` | Phase L2 Current (A L2) | `dg_phase_l2_current_a_l2` |
| `LT_PANEL` | Phase Current Y | `lt_phase_current_y` |
| `SUB_ENERGY_METER` | Y Current (A) | `sub_y_current` |
| `MAIN_ENERGY_METER` | Y-Current (A) | `main_y_current` |
| `AC` | Current L2 | `ac_current_l2` |
| `SOLAR_SYSTEM` | CURRENT_L2 | `solar_current_l2` |
| `INVERTER` | Y-Phase Current (A) | `inverter_y_phase_current_a` |
| `UPS` | Y-Phase Current (A) | `ups_y_phase_current_a` |

### 12. `elec_current_l3` (Current Phase 3 (B)) — 8 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `DG_SET` | Phase L3 Current (A L3) | `dg_phase_l3_current_a_l3` |
| `LT_PANEL` | Phase Current B | `lt_phase_current_b` |
| `SUB_ENERGY_METER` | B Current (A) | `sub_b_current` |
| `MAIN_ENERGY_METER` | B-Current (A) | `main_b_current` |
| `AC` | Current L3 | `ac_current_l3` |
| `SOLAR_SYSTEM` | CURRENT_L3 | `solar_current_l3` |
| `INVERTER` | B-Phase Current (A) | `inverter_b_phase_current_a` |
| `UPS` | B-Phase Current (A) | `ups_b_phase_current_a` |

### 13. `elec_voltage_l1` (Voltage Phase 1 (R) to Neutral) — 6 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | Voltage R (V) | `sub_voltage_r` |
| `MAIN_ENERGY_METER` | R-Phase Voltage (V) | `main_r_phase_voltage` |
| `AC` | Voltage R-N | `ac_voltage_r_n` |
| `SOLAR_SYSTEM` | VOLTAGE_R_N | `solar_voltage_r_n` |
| `INVERTER` | R-Phase Voltage (V) | `inverter_r_phase_voltage_v` |
| `UPS` | R-Phase Voltage (V) | `ups_r_phase_voltage_v` |

### 14. `elec_voltage_l2` (Voltage Phase 2 (Y) to Neutral) — 6 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | Voltage Y (V) | `sub_voltage_y` |
| `MAIN_ENERGY_METER` | Y-Phase Voltage (V) | `main_y_phase_voltage` |
| `AC` | Voltage Y-N | `ac_voltage_y_n` |
| `SOLAR_SYSTEM` | VOLTAGE_Y_N | `solar_voltage_y_n` |
| `INVERTER` | Y-Phase Voltage (V) | `inverter_y_phase_voltage_v` |
| `UPS` | Y-Phase Voltage (V) | `ups_y_phase_voltage_v` |

### 15. `elec_phase_imbalance_pct` (Phase Current Imbalance) — 5 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | Phase Imbalance | `motor_phase_imbalance` |
| `LT_PANEL` | Phase Imbalance | `lt_phase_imbalance` |
| `SUB_ENERGY_METER` | Phase Imbalance (%) | `sub_phase_imbalance` |
| `INVERTER` | Voltage Imbalance (%) | `inverter_voltage_imbalance_pct` |
| `UPS` | Voltage Imbalance (%) | `ups_voltage_imbalance_pct` |

### 16. `elec_voltage_ln_avg` (Average Line-to-Neutral Voltage) — 5 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `DG_SET` | Phase-to-Neutral Voltage (V L-N) | `dg_phase_to_neutral_voltage_v_l_n` |
| `DG_SET` | Average Voltage Line-to-Neutral (V L-N) | `dg_average_voltage_line_to_neutral_v_l_n` |
| `MAIN_ENERGY_METER` | Avg Voltage L-N (V) | `main_avg_voltage_ln` |
| `INVERTER` | Phase Voltage (V) | `inverter_phase_voltage_v` |
| `UPS` | Phase Voltage (V) | `ups_phase_voltage_v` |

### 17. `sensor_ambient_temp_c` (Outdoor / Exterior Ambient Air Temperature) — 5 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `TRANSFORMER` | Ambient Temperature | `transformer_ambient_temperature` |
| `AQI_SENSOR` | Temperature | `aqi_ambient_temperature` |
| `SOLAR_SYSTEM` | Ambient Temperature (°C) | `solar_ambient_temperature_c` |
| `INVERTER` | Ambient Temperature (°C) | `inverter_ambient_temperature_c` |
| `UPS` | Ambient Temperature (°C) | `ups_ambient_temperature_c` |

### 18. `valve_status_open` (Valve Open Status) — 5 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Valve Status | `wm_valve_status` |
| `AG_TANK` | VALVE STATUS START | `ag_tank_valve_status_start` |
| `UG_TANK` | VALVE STATUS START | `ug_tank_valve_status_start` |
| `VALVE` | Valve Status | `valve_status_open_ind` |
| `HVAC` | Valve Status | `hvac_valve_status` |

### 19. `water_flow_rate_lpm` (Water Flow Rate) — 5 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Water Flow | `wm_water_flow` |
| `WATER_MANAGEMENT` | Flow Rate | `wm_flow_rate` |
| `PUMP` | Flow Rate | `pump_flow_rate_lpm` |
| `VALVE` | Flow Rate | `valve_flow_rate` |
| `HVAC` | Water Flow | `hvac_water_flow` |

### 20. `elec_voltage_l3` (Voltage Phase 3 (B) to Neutral) — 4 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | Voltage B (V) | `sub_voltage_b` |
| `MAIN_ENERGY_METER` | B-Phase Voltage (V) | `main_b_phase_voltage` |
| `INVERTER` | B-Phase Voltage (V) | `inverter_b_phase_voltage_v` |
| `UPS` | B-Phase Voltage (V) | `ups_b_phase_voltage_v` |

### 21. `elec_voltage_l3_l1` (Line-to-Line Voltage L3-L1 (B-R)) — 4 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `LT_PANEL` | Phase Voltage B-R | `lt_phase_voltage_b_r` |
| `MAIN_ENERGY_METER` | Voltage B-R (V) | `main_voltage_b_r` |
| `AC` | Voltage B-R | `ac_voltage_b_r` |
| `SOLAR_SYSTEM` | VOLTAGE_B_R | `solar_voltage_b_r` |

### 22. `meter_connected_status` (Meter Connection Status) — 4 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | Connected Status | `sub_connected_status` |
| `SUB_ENERGY_METER` | Meter Status | `sub_meter_status` |
| `MAIN_ENERGY_METER` | CONNECTED_STATUS | `main_connected_status` |
| `SOLAR_SYSTEM` | CONNECTED_STATUS | `solar_meter_connected_status` |

### 23. `sensor_humidity_pct` (Relative Air Humidity) — 4 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Humidity | `vrv_humidity` |
| `AQI_SENSOR` | Humidity | `aqi_relative_humidity` |
| `HVAC` | Humidity | `hvac_humidity` |
| `AC` | Humidity | `ac_humidity` |

### 24. `elec_apparent_power_avg_kva` (Average Apparent Power across Phases) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MAIN_ENERGY_METER` | Power KVA (AVG) (Avg Apparent Power - kVA) | `main_power_kva_avg` |
| `AC` | Power kVA (Avg.) | `ac_power_kva_avg` |
| `SOLAR_SYSTEM` | POWER_KVA_AVG | `solar_power_kva_avg` |

### 25. `elec_kvarh_reactive` (Reactive Energy Total) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | Reactive Energy (kVARh - Reactive Energy Hour) | `sub_reactive_energy_kvarh` |
| `SUB_ENERGY_METER` | kVARh (Reactive Energy - Kilovolt Ampere Reactive Hour) | `sub_kvarh_reactive_energy` |
| `MAIN_ENERGY_METER` | Eq (Reactive Energy - kVARh) | `main_eq_reactive_energy_kvarh` |

### 26. `elec_load_l1_kw` (Phase 1 (R) Active Load) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | EB R Load Set (kW) | `sub_eb_r_load_set` |
| `SUB_ENERGY_METER` | DG R Load Set (kW) | `sub_dg_r_load_set` |
| `MAIN_ENERGY_METER` | R-Phase Load (kW) | `main_r_phase_load_kw` |

### 27. `elec_load_l2_kw` (Phase 2 (Y) Active Load) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | EB Y Load Set (kW) | `sub_eb_y_load_set` |
| `SUB_ENERGY_METER` | DG Y Load Set (kW) | `sub_dg_y_load_set` |
| `MAIN_ENERGY_METER` | Y-Phase Load (kW) | `main_y_phase_load_kw` |

### 28. `elec_load_l3_kw` (Phase 3 (B) Active Load) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | EB B Load Set (kW) | `sub_eb_b_load_set` |
| `SUB_ENERGY_METER` | DG B Load Set (kW) | `sub_dg_b_load_set` |
| `MAIN_ENERGY_METER` | B-Phase Load (kW) | `main_b_phase_load_kw` |

### 29. `elec_power_factor_l1` (Power Factor Phase 1 (R)) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MAIN_ENERGY_METER` | PF-R (R-Phase Power Factor) | `main_pf_r` |
| `AC` | PF-R | `ac_pf_r` |
| `SOLAR_SYSTEM` | PF_R | `solar_pf_r` |

### 30. `elec_power_factor_l2` (Power Factor Phase 2 (Y)) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MAIN_ENERGY_METER` | PF-Y (Y-Phase Power Factor) | `main_pf_y` |
| `AC` | PF-Y | `ac_pf_y` |
| `SOLAR_SYSTEM` | PF_Y | `solar_pf_y` |

### 31. `elec_power_factor_l3` (Power Factor Phase 3 (B)) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MAIN_ENERGY_METER` | PF-B (B-Phase Power Factor) | `main_pf_b` |
| `AC` | PF-B | `ac_pf_b` |
| `SOLAR_SYSTEM` | PF_B | `solar_pf_b` |

### 32. `elec_voltage_l1_l2` (Line-to-Line Voltage L1-L2 (R-Y)) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `DG_SET` | Line-to-Line Voltage L1-L2 (V) | `dg_line_to_line_voltage_l1_l2_v` |
| `LT_PANEL` | Phase Voltage R-Y | `lt_phase_voltage_r_y` |
| `MAIN_ENERGY_METER` | Voltage R-Y (V) | `main_voltage_r_y` |

### 33. `inverter_status_run` (Power Inverter Operational Running Status) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Inverter Status | `solar_inverter_status` |
| `INVERTER` | Inverter Status | `inverter_status_run_ind` |
| `UPS` | Inverter Status | `ups_inverter_status` |

### 34. `motor_alarm_phase_failure` (Motor Phase Failure Alarm) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | Phase Failure | `motor_phase_failure` |
| `PUMP` | Phase Failure | `pump_phase_failure_alarm` |
| `INVERTER` | Phase Failure Alarm | `inverter_phase_failure_alarm` |

### 35. `motor_speed_rpm` (Motor Rotational Speed) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | Speed RPM | `motor_speed_rpm` |
| `UG_TANK` | RUNNING ROTATION SPEED | `ug_tank_running_rotation_speed` |
| `PUMP` | Speed RPM | `pump_speed_rpm` |

### 36. `motor_temp_c` (Motor Housing Temperature) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | Temperature | `motor_temperature` |
| `PUMP` | Motor Temperature | `pump_motor_temperature_c` |
| `INVERTER` | Motor Temperature (°C) | `inverter_motor_temperature_c` |

### 37. `panel_alarm_short_circuit` (Panel Short Circuit Fault Alarm) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `LT_PANEL` | Short Circuit | `lt_short_circuit` |
| `BREAKER` | Short Circuit | `breaker_short_circuit_alarm` |
| `INVERTER` | Short Circuit Fault | `inverter_short_circuit_fault` |

### 38. `pump_alarm_fault` (Pump General Fault Alarm) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Pump Fault | `wm_pump_fault` |
| `FIRE_SYSTEM` | Pump Fault | `fire_pump_fault` |
| `PUMP` | Pump Fault | `pump_fault_alarm` |

### 39. `pump_mode_auto` (Pump Auto/Manual Mode Status) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Auto/Manual Mode | `wm_auto_manual_mode` |
| `UG_TANK` | AUTO MODE | `ug_tank_auto_mode` |
| `PUMP` | Auto / Manual Mode | `pump_auto_manual_mode` |

### 40. `pump_status_run` (Pump Operational Running Status) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Pump Status | `wm_pump_status` |
| `PUMP` | Pump Status | `pump_status_run_ind` |
| `HVAC` | Pump Status | `hvac_pump_status` |

### 41. `sensor_room_temp_c` (Indoor Occupied Room Air Temperature) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Room Temperature | `vrv_room_temperature` |
| `HVAC` | Room Temperature | `hvac_room_temperature` |
| `AC` | Room Temperature | `ac_room_temperature` |

### 42. `valve_command_open` (Actuator Valve Open Command) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AG_TANK` | OPEN VALVE | `ag_tank_open_valve` |
| `UG_TANK` | OPEN VALVE | `ug_tank_open_valve` |
| `VALVE` | Valve Open/Close | `valve_open_close_command` |

### 43. `vfd_dc_bus_voltage_v` (Power Converter DC Bus Link Voltage) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `UG_TANK` | BUS VOLTAGE | `ug_tank_bus_voltage` |
| `INVERTER` | DC Bus Voltage (V) | `inverter_dc_bus_voltage_v` |
| `UPS` | DC Bus Voltage (V) | `ups_dc_bus_voltage_v` |

### 44. `vfd_output_frequency` (VFD Output Frequency) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | VFD Frequency | `motor_vfd_output_frequency` |
| `UG_TANK` | CURRENT FREQUENCY | `ug_tank_current_frequency` |
| `PUMP` | Frequency | `pump_frequency_hz` |

### 45. `vrv_alarm_filter` (VRV Indoor Unit Air Filter Clogged Alarm) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Filter Alarm | `vrv_filter_alarm` |
| `HVAC` | Filter Status | `hvac_filter_status` |
| `AC` | Filter Status | `ac_filter_status` |

### 46. `vrv_alarm_temperature` (VRV High/Low Room Temperature Deviation Alarm) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Temperature Alarm | `vrv_temperature_alarm` |
| `HVAC` | High Temperature Alarm | `hvac_high_temperature_alarm` |
| `AC` | Temperature Alarm | `ac_temperature_alarm` |

### 47. `vrv_compressor_status_run` (VRV Inverter Compressor Running Status) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Compressor Status | `vrv_compressor_status` |
| `HVAC` | Compressor Status | `hvac_compressor_status` |
| `AC` | Compressor Status | `ac_compressor_status` |

### 48. `vrv_fan_speed_step` (VRV Blower Fan Speed Step) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Fan Speed | `vrv_fan_speed` |
| `HVAC` | Fan Speed | `hvac_fan_speed` |
| `AC` | Fan Speed | `ac_fan_speed` |

### 49. `vrv_temp_setpoint_c` (VRV Thermostat Temperature Setpoint) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Set Temperature | `vrv_set_temperature` |
| `HVAC` | Set Temperature | `hvac_set_temperature` |
| `AC` | Set Temperature | `ac_set_temperature` |

### 50. `water_pressure_bar` (Water Line Pressure) — 3 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Water Pressure | `wm_water_pressure` |
| `PUMP` | Pressure | `pump_pressure_bar` |
| `HVAC` | Water Pressure | `hvac_water_pressure` |

### 51. `battery_current_a` (Battery Total DC Charge/Discharge Current) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Battery Current (A) | `solar_battery_current_a` |
| `UPS` | Battery Current (A) | `ups_battery_current_a` |

### 52. `battery_runtime_remaining_mins` (Battery Autonomy Backup Runtime Remaining) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `UPS` | Battery Runtime Remaining (Minutes) | `ups_battery_runtime_remaining_mins` |
| `UPS` | Battery Backup Time (Minutes) | `ups_battery_backup_time_mins` |

### 53. `battery_state_of_charge_pct` (Battery Bank State of Charge (SOC)) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Battery State of Charge (%) | `solar_battery_soc_pct` |
| `UPS` | Battery State of Charge (%) | `ups_battery_soc_pct` |

### 54. `battery_status_healthy` (Battery Operating Normal Health Status) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Battery Status | `solar_battery_status` |
| `UPS` | Battery Status | `ups_battery_status` |

### 55. `battery_voltage_v` (Battery DC Bus Terminal Voltage) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Battery Voltage (V) | `solar_battery_voltage_v` |
| `UPS` | Battery Voltage (V) | `ups_battery_voltage_v` |

### 56. `breaker_alarm_trip` (Breaker Trip Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `LT_PANEL` | Breaker Trip | `lt_breaker_trip` |
| `BREAKER` | Breaker Trip | `breaker_trip_alarm` |

### 57. `breaker_cmd_switch` (Breaker Remote Close/Open Command) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `LT_PANEL` | Breaker ON/OFF | `lt_breaker_on_off` |
| `BREAKER` | Breaker ON/OFF | `breaker_on_off_command` |

### 58. `breaker_status_closed` (Breaker Closed Status) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `LT_PANEL` | Breaker Status | `lt_breaker_status` |
| `BREAKER` | Breaker Status | `breaker_status_closed_ind` |

### 59. `dg_engine_hours_total` (Total Cumulative Lifetime Engine Hours) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `DG_SET` | Total Engine Hours (HRS) | `dg_total_engine_hours_hrs` |
| `DG_SET` | Engine Run Time (Total Hours) | `dg_engine_run_time_total_hours` |

### 60. `dg_start_count` (Engine Total Start Count) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `DG_SET` | Start Count (Number of Starts) | `dg_start_count_number_of_starts` |
| `DG_SET` | Number of Starts (Start Count) | `dg_number_of_starts_start_count` |

### 61. `elec_active_power_l1_kw` (Phase L1 / R Active Power) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AC` | kW-R | `ac_kw_r` |
| `SOLAR_SYSTEM` | KW_R | `solar_kw_r` |

### 62. `elec_active_power_l2_kw` (Phase L2 / Y Active Power) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AC` | kW-Y | `ac_kw_y` |
| `SOLAR_SYSTEM` | KW_Y | `solar_kw_y` |

### 63. `elec_active_power_l3_kw` (Phase L3 / B Active Power) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AC` | kW-B | `ac_kw_b` |
| `SOLAR_SYSTEM` | KW_B | `solar_kw_b` |

### 64. `elec_current_imbalance_pct` (Three-Phase Current Imbalance Percentage) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `INVERTER` | Current Imbalance (%) | `inverter_current_imbalance_pct` |
| `UPS` | Current Imbalance (%) | `ups_current_imbalance_pct` |

### 65. `elec_kvah_eb` (Grid / EB Apparent Energy Consumption) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | EB KVAH (Grid Apparent Energy - kVAh) | `sub_eb_kvah` |
| `MAIN_ENERGY_METER` | EB KVAH (Grid Apparent Energy - kVAh) | `main_eb_kvah` |

### 66. `elec_kwh_dg` (Generator Source Active Energy at Feeder) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | DG KWH (Generator Active Energy - kWh) | `sub_dg_kwh` |
| `MAIN_ENERGY_METER` | DG KWH (Generator Active Energy - kWh) | `main_dg_kwh` |

### 67. `elec_kwh_eb` (Grid / EB Active Energy Consumption) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | EB KWH (Grid Active Energy - kWh) | `sub_eb_kwh` |
| `MAIN_ENERGY_METER` | EB KWH (Grid Active Energy - kWh) | `main_eb_kwh` |

### 68. `elec_kwh_export` (Active Energy Export) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | Export Energy (kWh - Active Energy) | `sub_export_energy_kwh` |
| `SOLAR_SYSTEM` | Export Energy (kWh) | `solar_export_energy_kwh` |

### 69. `elec_kwh_import` (Active Energy Import (Forward Grid Active Energy)) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | Import Energy (kWh - Active Energy) | `sub_import_energy_kwh` |
| `SOLAR_SYSTEM` | Import Energy (kWh) | `solar_import_energy_kwh` |

### 70. `elec_kwh_l1` (Phase L1 Cumulative Active Energy Totalizer) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AC` | kWh-R | `ac_kwh_r` |
| `SOLAR_SYSTEM` | KWH_R | `solar_kwh_r` |

### 71. `elec_kwh_l2` (Phase L2 Cumulative Active Energy Totalizer) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AC` | kWh-Y | `ac_kwh_y` |
| `SOLAR_SYSTEM` | KWH_Y | `solar_kwh_y` |

### 72. `elec_kwh_l3` (Phase L3 Cumulative Active Energy Totalizer) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AC` | kWh-B | `ac_kwh_b` |
| `SOLAR_SYSTEM` | KWH_B | `solar_kwh_b` |

### 73. `elec_thd_voltage_pct` (Voltage Total Harmonic Distortion) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `INVERTER` | Harmonic Distortion THD (%) | `inverter_harmonic_distortion_thd` |
| `UPS` | Output Harmonic Distortion THD (%) | `ups_output_thd_pct` |

### 74. `elec_voltage_l2_l3` (Line-to-Line Voltage L2-L3 (Y-B)) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `LT_PANEL` | Phase Voltage Y-B | `lt_phase_voltage_y_b` |
| `MAIN_ENERGY_METER` | Voltage Y-B (V) | `main_voltage_y_b` |

### 75. `inverter_alarm_fault` (Inverter Internal Protection Fault Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Inverter Fault Status | `solar_inverter_fault_status` |
| `INVERTER` | Fault Status | `inverter_fault_status` |

### 76. `inverter_temp_internal_c` (Inverter Enclosure Internal Ambient Temperature) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `INVERTER` | Internal Temperature (°C) | `inverter_internal_temperature` |
| `UPS` | Inverter Temperature (°C) | `ups_inverter_temperature_c` |

### 77. `meter_alarm_low_balance_cut` (Low Balance Disconnect Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | Low Balance Cut | `sub_low_balance_cut` |
| `MAIN_ENERGY_METER` | LOW_BALANCE_CUT | `main_low_balance_cut` |

### 78. `meter_alarm_overload_trip` (Meter Overload Trip Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | Overload Trip | `sub_overload_trip` |
| `MAIN_ENERGY_METER` | OVERLOAD_TRIP | `main_overload_trip` |

### 79. `meter_balance_amount` (Prepaid Energy Balance) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | Balance (₹) | `sub_balance_inr` |
| `MAIN_ENERGY_METER` | Balance (₹) | `main_balance_inr` |

### 80. `meter_dg_tariff_rate` (Generator Tariff Rate) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | DG Tariff (₹/kWh) | `sub_dg_tariff` |
| `MAIN_ENERGY_METER` | DG Tariff (₹/kWh) | `main_dg_tariff` |

### 81. `meter_eb_dg_status` (Source Incomer Selection Status (EB vs DG)) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | EB/DG Status | `sub_eb_dg_status` |
| `SOLAR_SYSTEM` | EB_DG_STATUS | `solar_eb_dg_status` |

### 82. `meter_eb_tariff_rate` (Grid / EB Tariff Rate) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SUB_ENERGY_METER` | EB Tariff (₹/kWh) | `sub_eb_tariff` |
| `MAIN_ENERGY_METER` | EB Tariff (₹/kWh) | `main_eb_tariff` |

### 83. `motor_alarm_overcurrent` (Motor Overcurrent Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | Overcurrent | `motor_overcurrent` |
| `PUMP` | Overcurrent | `pump_overcurrent_alarm` |

### 84. `motor_alarm_overload` (Motor Overload Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | Overload Status | `motor_overload_status` |
| `PUMP` | Overload | `pump_overload_alarm` |

### 85. `motor_load_pct` (Motor Mechanical Load Percentage) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | Load % | `motor_load_pct` |
| `PUMP` | Load % | `pump_motor_load_pct` |

### 86. `motor_torque_nm` (Motor Shaft Torque) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | Torque | `motor_torque` |
| `UG_TANK` | OUTPUT TORQUE | `ug_tank_output_torque` |

### 87. `panel_alarm_earth_fault` (Panel Earth Leakage Fault Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `LT_PANEL` | Earth Fault | `lt_earth_fault` |
| `BREAKER` | Earth Fault | `breaker_earth_fault_alarm` |

### 88. `panel_alarm_overload` (Panel Overload Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `LT_PANEL` | Overload | `lt_overload` |
| `BREAKER` | Overload | `breaker_overload_alarm` |

### 89. `pipe_alarm_leakage` (Pipeline Leakage Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Leakage Status | `wm_leakage_status` |
| `VALVE` | Leakage Status | `valve_leakage_status` |

### 90. `pump_alarm_dry_run` (Pump Dry-Run Protection Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Dry-Run Alarm | `wm_dry_run_alarm` |
| `PUMP` | Dry-Run Alarm | `pump_dry_run_alarm` |

### 91. `pump_alarm_trip` (Pump Electrical Trip Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Pump Trip | `wm_pump_trip` |
| `PUMP` | Pump Trip | `pump_trip_alarm` |

### 92. `pump_command_start` (Water Pump Start Command Dispatch) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `UG_TANK` | START COMMAND | `ug_tank_start_command` |
| `PUMP` | Start / Stop Pump | `pump_start_stop_command` |

### 93. `solar_alarm_ac_overvoltage` (Solar Inverter AC Grid Overvoltage Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | AC Overvoltage Alarm | `solar_ac_overvoltage_alarm` |
| `INVERTER` | Overvoltage Alarm | `inverter_overvoltage_alarm` |

### 94. `solar_alarm_ground_fault` (Solar DC Ground Fault Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Ground Fault Alarm | `solar_ground_fault_alarm` |
| `INVERTER` | Ground Fault | `inverter_ground_fault` |

### 95. `solar_alarm_overtemp` (Solar Generating System High Temperature Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Overtemperature Alarm | `solar_overtemperature_alarm` |
| `INVERTER` | Overtemperature Alarm | `inverter_overtemperature_alarm` |

### 96. `solar_dc_power_kw` (Photovoltaic Array DC Input Power) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | DC Input Power (kW) | `solar_dc_input_power_kw` |
| `INVERTER` | PV Input Power (kW) | `inverter_pv_input_power_kw` |

### 97. `solar_energy_generation_daily_kwh` (Solar Generation Daily Energy Yield) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Daily Energy Generation (kWh) | `solar_daily_energy_generation_kwh` |
| `INVERTER` | Daily Energy Generation (kWh) | `inverter_daily_energy_generation_kwh` |

### 98. `solar_energy_generation_monthly_kwh` (Solar Generation Monthly Energy Yield) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Monthly Energy Generation (kWh) | `solar_monthly_energy_generation_kwh` |
| `INVERTER` | Monthly Energy Generation (kWh) | `inverter_monthly_energy_generation_kwh` |

### 99. `solar_energy_generation_total_kwh` (Solar Generation Cumulative Energy Yield) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Total Energy Generation (kWh) | `solar_total_energy_generation_kwh` |
| `INVERTER` | Total Energy Generation (kWh) | `inverter_total_energy_generation_kwh` |

### 100. `solar_energy_generation_yearly_kwh` (Solar Generation Yearly Energy Yield) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Yearly Energy Generation (kWh) | `solar_yearly_energy_generation_kwh` |
| `INVERTER` | Yearly Energy Generation (kWh) | `inverter_yearly_energy_generation_kwh` |

### 101. `solar_mppt_current_a` (Maximum Power Point Tracker (MPPT) Current) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | MPPT Current (A) | `solar_mppt_current_a` |
| `INVERTER` | MPPT Current (A) | `inverter_mppt_current_a` |

### 102. `solar_mppt_power_kw` (Maximum Power Point Tracker (MPPT) Power) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | MPPT Power (kW) | `solar_mppt_power_kw` |
| `INVERTER` | MPPT Power (kW) | `inverter_mppt_power_kw` |

### 103. `solar_mppt_voltage_v` (Maximum Power Point Tracker (MPPT) Voltage) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | MPPT Voltage (V) | `solar_mppt_voltage_v` |
| `INVERTER` | MPPT Voltage (V) | `inverter_mppt_voltage_v` |

### 104. `solar_string_current_a` (PV Panel String Input Current) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Solar Panel String Current (A) | `solar_panel_string_current_a` |
| `INVERTER` | PV String Current (A) | `inverter_pv_string_current_a` |

### 105. `solar_string_voltage_v` (PV Panel String Input Voltage) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `SOLAR_SYSTEM` | Solar Panel String Voltage (V) | `solar_panel_string_voltage_v` |
| `INVERTER` | PV String Voltage (V) | `inverter_pv_string_voltage_v` |

### 106. `tank_ag_level_pct` (Above Ground (AG) Water Tank Level Percentage) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | AG Tank Level | `wm_ag_tank_level` |
| `AG_TANK` | WATER LEVEL % | `ag_tank_water_level_pct` |

### 107. `tank_alarm_overflow` (Water Storage Tank High Overflow Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AG_TANK` | OVERFLOW ALARM | `ag_tank_overflow_alarm` |
| `UG_TANK` | OVERFLOW ALARM | `ug_tank_overflow_alarm` |

### 108. `tank_capacity_liters` (Total Storage Tank Capacity) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AG_TANK` | TANK CAPACITY | `ag_tank_capacity_liters` |
| `UG_TANK` | TANK CAPACITY | `ug_tank_capacity_liters` |

### 109. `tank_ug_level_pct` (Underground (UG) Water Tank Level Percentage) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | UG Tank Level | `wm_ug_tank_level` |
| `UG_TANK` | WATER LEVEL % | `ug_tank_water_level_pct` |

### 110. `tank_water_level_m` (Tank Physical Water Level) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AG_TANK` | WATER LEVEL | `ag_tank_water_level_m` |
| `UG_TANK` | WATER LEVEL | `ug_tank_water_level_m` |

### 111. `valve_command_close` (Actuator Valve Close Command) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AG_TANK` | CLOSE VALVE | `ag_tank_close_valve` |
| `UG_TANK` | CLOSE VALVE | `ug_tank_close_valve` |

### 112. `valve_status_closed` (Actuator Valve Closed Status) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AG_TANK` | VALVE STATUS STOP | `ag_tank_valve_status_stop` |
| `UG_TANK` | VALVE STATUS STOP | `ug_tank_valve_status_stop` |

### 113. `vfd_alarm_fault` (VFD Inverter Fault Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `MOTOR` | VFD Fault | `motor_vfd_fault` |
| `PUMP` | VFD Fault | `pump_vfd_fault_alarm` |

### 114. `vfd_dc_bus_current_a` (Power Converter DC Bus Link Current) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `INVERTER` | DC Bus Current (A) | `inverter_dc_bus_current_a` |
| `UPS` | DC Bus Current (A) | `ups_dc_bus_current_a` |

### 115. `vfd_frequency_setpoint_hz` (VFD Speed / Output Frequency Setpoint) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `PUMP` | Frequency Setpoint | `pump_frequency_setpoint_hz` |
| `INVERTER` | Frequency Setpoint (Hz) | `inverter_frequency_setpoint_hz` |

### 116. `vrv_alarm_communication` (VRV DIII-Net Communication Failure Alarm) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Communication Alarm | `vrv_communication_alarm` |
| `AC` | Communication Status | `ac_communication_status` |

### 117. `vrv_fan_status_run` (VRV Condenser Fan Running Status) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Fan Status | `vrv_fan_status` |
| `HVAC` | Fan Status | `hvac_fan_status` |

### 118. `vrv_mode_auto` (VRV Auto Seasonal Mode Active) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Auto Mode | `vrv_auto_mode` |
| `AC` | Auto/Manual | `ac_auto_manual` |

### 119. `vrv_mode_cooling` (VRV Cooling Mode Active) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Cooling Mode | `vrv_cooling_mode` |
| `AC` | Cooling | `ac_cooling_mode` |

### 120. `vrv_mode_heating` (VRV Heating Mode Active) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Heating Mode | `vrv_heating_mode` |
| `AC` | Heating | `ac_heating_mode` |

### 121. `vrv_temp_return_air_c` (VRV Return Air Intake Temperature) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Return Air Temperature | `vrv_return_air_temperature` |
| `AC` | Return Air Temperature | `ac_return_air_temp` |

### 122. `vrv_temp_supply_air_c` (VRV Supply Air Discharge Temperature) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `VRV` | Supply Air Temperature | `vrv_supply_air_temperature` |
| `AC` | Supply Air Temperature | `ac_supply_air_temp` |

### 123. `water_inlet_flow_rate_lpm` (Inlet Water Flow Rate) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AG_TANK` | INLET FLOW | `ag_tank_inlet_flow` |
| `UG_TANK` | INLET FLOW | `ug_tank_inlet_flow` |

### 124. `water_inlet_pressure_bar` (Inlet Water Pressure) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Inlet Pressure | `wm_inlet_pressure` |
| `VALVE` | Inlet Pressure | `valve_inlet_pressure` |

### 125. `water_outlet_flow_rate_lpm` (Outlet Water Flow Rate) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `AG_TANK` | OUTLET FLOW | `ag_tank_outlet_flow` |
| `UG_TANK` | OUTLET FLOW | `ug_tank_outlet_flow` |

### 126. `water_outlet_pressure_bar` (Outlet Water Pressure) — 2 Aliases

| Template Code | Source Parameter Name | Scoped Alias |
| :--- | :--- | :--- |
| `WATER_MANAGEMENT` | Outlet Pressure | `wm_outlet_pressure` |
| `VALVE` | Outlet Pressure | `valve_outlet_pressure` |

