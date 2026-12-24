REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT SELECT ON users,roles,user_roles,user_devices,device_permissions,devices,module_bindings,
 acquisition_plans,model_metrics,device_states,telemetry_rollups,audit_logs TO hainan_api;
GRANT INSERT ON user_devices,audit_logs TO hainan_api;
GRANT USAGE ON SEQUENCE audit_logs_audit_id_seq TO hainan_api;
