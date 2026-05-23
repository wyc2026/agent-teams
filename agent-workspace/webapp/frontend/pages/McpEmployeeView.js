function McpEmployeeView({ authFetch }) {
  var [credentials, setCredentials] = useState([]);
  var [loading, setLoading] = useState(true);
  var [configuring, setConfiguring] = useState(null);
  var [configForm, setConfigForm] = useState({ api_key: '', extra_env: '{}' });
  var [searchText, setSearchText] = useState('');
  var [saving, setSaving] = useState(false);

  var loadCredentials = useCallback(async function() {
    try {
      var res = await authFetch('/api/user/mcp/credentials');
      var data = await res.json();
      setCredentials(Array.isArray(data) ? data : (Array.isArray(data.credentials) ? data.credentials : []));
    } catch (e) {}
    setLoading(false);
  }, [authFetch]);

  useEffect(function() { loadCredentials(); }, [loadCredentials]);

  var openConfigure = function(cred) {
    setConfiguring(cred);
    setConfigForm({
      api_key: cred.api_key || '',
      extra_env: cred.extra_env ? (typeof cred.extra_env === 'string' ? cred.extra_env : JSON.stringify(cred.extra_env, null, 2)) : '{}',
    });
  };

  var saveConfig = async function() {
    setSaving(true);
    try {
      var body = { api_key: configForm.api_key };
      if (configForm.extra_env) {
        try { body.extra_env = JSON.parse(configForm.extra_env); } catch (e) { body.extra_env = {}; }
      }
      var serverName = configuring.server_name || configuring.name || configuring.display_name;
      var res = await authFetch('/api/user/mcp/credentials/' + encodeURIComponent(serverName), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        setConfiguring(null);
        loadCredentials();
      }
    } catch (e) {}
    setSaving(false);
  };

  if (loading) {
    return React.createElement('div', { style: { padding: 24, color: 'var(--text-secondary)' } }, '加载中...');
  }

  return React.createElement('div', { className: 'mcp-page' },
    React.createElement('div', { className: 'page-header' },
      React.createElement('div', null,
        React.createElement('h2', null, 'MCP 凭证管理'),
        React.createElement('p', { style: { fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 } }, '管理你的 MCP 服务器访问凭证')
      )
    ),
    React.createElement('input', {
      type: 'text', placeholder: '搜索...', value: searchText,
      onChange: function(e) { setSearchText(e.target.value); },
      style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, width: 'auto', maxWidth: 320, boxSizing: 'border-box', marginBottom: 16, background: 'var(--bg)', color: 'var(--text)' }
    }),
    credentials.length === 0
      ? React.createElement('div', { style: { padding: 40, textAlign: 'center', color: 'var(--text-muted)' } }, '暂无可用 MCP 服务器')
      : React.createElement('div', null,
          credentials.filter(function(c) {
            if (!searchText) return true;
            var q = searchText.toLowerCase();
            return (c.display_name || c.name || c.server_name || '').toLowerCase().indexOf(q) >= 0;
          }).map(function(c) {
            var configured = c.configured || c.is_configured || (c.api_key && c.api_key.length > 0);
            var denied = c.denied || c.access === 'denied';
            var serverName = c.server_name || c.name || c.display_name;
            var displayName = c.display_name || c.name || serverName;
            var badgeClass = denied ? 'denied' : (configured ? 'configured' : 'unconfigured');
            var badgeText = denied ? '已拒绝' : (configured ? '已配置' : '未配置');
            return React.createElement('div', { key: serverName, className: 'mcp-server-card' },
              React.createElement('div', { className: 'server-header' },
                React.createElement('div', null,
                  React.createElement('div', { className: 'server-name' }, displayName),
                  c.description ? React.createElement('div', { className: 'server-desc' }, c.description) : null
                ),
                React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                  React.createElement('span', { className: 'config-badge ' + badgeClass }, badgeText),
                  !denied ? React.createElement('button', {
                    className: 'admin-btn admin-btn-secondary',
                    style: { padding: '4px 10px', fontSize: 12 },
                    onClick: function() { openConfigure(c); }
                  }, configured ? '编辑' : '配置') : null
                )
              )
            );
          })
        ),
    // Configure modal
    configuring ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setConfiguring(null); } },
      React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
        React.createElement('h3', null, '配置 MCP 凭证'),
        React.createElement('p', { style: { fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 } },
          '配置 ' + (configuring.display_name || configuring.name || configuring.server_name || '')
        ),
        React.createElement('div', { className: 'admin-form-group' },
          React.createElement('label', { className: 'admin-form-label' }, 'API Key'),
          React.createElement('input', { className: 'admin-form-input', value: configForm.api_key, onChange: function(e) { setConfigForm(function(f) { return { ...f, api_key: e.target.value }; }); }, placeholder: '输入 API Key' })
        ),
        React.createElement('div', { className: 'admin-form-group' },
          React.createElement('label', { className: 'admin-form-label' }, '额外环境变量 (JSON)'),
          React.createElement('textarea', { className: 'admin-form-input', value: configForm.extra_env, onChange: function(e) { setConfigForm(function(f) { return { ...f, extra_env: e.target.value }; }); }, placeholder: '{"key": "value"}', rows: 4 })
        ),
        React.createElement('div', { className: 'modal-actions' },
          React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setConfiguring(null); } }, '取消'),
          React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: saveConfig, disabled: saving },
            saving ? '保存中...' : '保存'
          )
        )
      )
    ) : null
  );
}

// =======================================================================
// McpPage
// =======================================================================
