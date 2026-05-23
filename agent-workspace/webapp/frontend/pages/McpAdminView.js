function McpAdminView({ authFetch }) {
  var [servers, setServers] = useState([]);
  var [loading, setLoading] = useState(true);
  var [showModal, setShowModal] = useState(false);
  var [editingServer, setEditingServer] = useState(null);
  var [form, setForm] = useState({ name: '', display_name: '', description: '', type: 'stdio', command: '', args: '[]', url: '' });
  var [saving, setSaving] = useState(false);
  var [deleteConfirm, setDeleteConfirm] = useState(null);
  var [searchText, setSearchText] = useState('');

  var loadServers = useCallback(async function() {
    try {
      var res = await authFetch('/api/mcp/servers');
      var data = await res.json();
      setServers(data.servers || data || []);
    } catch (e) {}
    setLoading(false);
  }, [authFetch]);

  useEffect(function() { loadServers(); }, [loadServers]);

  var openCreate = function() {
    setEditingServer(null);
    setForm({ name: '', display_name: '', description: '', type: 'stdio', command: '', args: '[]', url: '' });
    setShowModal(true);
  };

  var openEdit = function(server) {
    setEditingServer(server);
    setForm({
      name: server.name || '',
      display_name: server.display_name || server.name || '',
      description: server.description || '',
      type: server.type || 'stdio',
      command: server.command || '',
      args: server.args ? (typeof server.args === 'string' ? server.args : JSON.stringify(server.args, null, 2)) : '[]',
      url: server.url || '',
    });
    setShowModal(true);
  };

  var saveServer = async function() {
    setSaving(true);
    try {
      var body = { ...form };
      if (body.args) {
        try { body.args = JSON.parse(body.args); } catch (e) { body.args = []; }
      }
      var method = editingServer ? 'PUT' : 'POST';
      var sid = editingServer ? (editingServer.id || editingServer.server_id) : null;
      var url = sid ? '/api/mcp/servers/' + sid : '/api/mcp/servers';
      var res = await authFetch(url, {
        method: method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        setShowModal(false);
        setEditingServer(null);
        loadServers();
      }
    } catch (e) {}
    setSaving(false);
  };

  var deleteServer = async function(server) {
    try {
      await authFetch('/api/mcp/servers/' + (server.id || server.server_id), { method: 'DELETE' });
      setDeleteConfirm(null);
      loadServers();
    } catch (e) {}
  };

  if (loading) {
    return React.createElement('div', { style: { padding: 24, color: 'var(--text-secondary)' } }, '加载中...');
  }

  return React.createElement('div', { className: 'mcp-page' },
    React.createElement('div', { className: 'page-header' },
      React.createElement('div', null,
        React.createElement('h2', null, 'MCP 服务器管理'),
        React.createElement('p', { style: { fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 } }, '管理 MCP (Model Context Protocol) 服务器配置')
      ),
      React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: openCreate }, '+ 添加服务器')
    ),
    React.createElement('input', {
      type: 'text', placeholder: '搜索 MCP 服务器...', value: searchText,
      onChange: function(e) { setSearchText(e.target.value); },
      style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, width: 'auto', maxWidth: 320, boxSizing: 'border-box', marginBottom: 16, background: 'var(--bg)', color: 'var(--text)' }
    }),
    servers.length === 0
      ? React.createElement('div', { style: { padding: 40, textAlign: 'center', color: 'var(--text-muted)' } }, '暂无 MCP 服务器')
      : React.createElement('table', { className: 'mcp-table' },
          React.createElement('thead', null,
            React.createElement('tr', null,
              React.createElement('th', null, '名称'),
              React.createElement('th', null, '类型'),
              React.createElement('th', null, '命令/URL'),
              React.createElement('th', null, '操作')
            )
          ),
          React.createElement('tbody', null,
            servers.filter(function(s) {
              if (!searchText) return true;
              var name = (s.display_name || s.name || '').toLowerCase();
              var q = searchText.toLowerCase();
              return name.indexOf(q) >= 0;
            }).map(function(s) {
              var sid = s.id || s.server_id;
              return React.createElement('tr', { key: sid },
                React.createElement('td', null,
                  React.createElement('div', { style: { fontWeight: 500 } }, s.display_name || s.name || ''),
                  s.description ? React.createElement('div', { style: { fontSize: 11, color: 'var(--text-muted)' } }, s.description) : null
                ),
                React.createElement('td', null, React.createElement('span', { className: 'role-tag' }, (s.type || 'stdio').toUpperCase())),
                React.createElement('td', null, React.createElement('span', { style: { fontSize: 12, fontFamily: 'monospace' } }, s.command || s.url || '-')),
                React.createElement('td', null,
                  React.createElement('div', { className: 'server-actions' },
                    React.createElement('button', { className: 'admin-btn admin-btn-secondary', style: { padding: '4px 10px', fontSize: 12 }, onClick: function() { openEdit(s); } }, '编辑'),
                    React.createElement('button', { className: 'admin-btn admin-btn-danger', style: { padding: '4px 10px', fontSize: 12 }, onClick: function() { setDeleteConfirm(s); } }, '删除')
                  )
                )
              );
            })
          )
        ),
    // Add/Edit modal
    showModal ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setShowModal(false); } },
      React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
        React.createElement('h3', null, editingServer ? '编辑 MCP 服务器' : '添加 MCP 服务器'),
        React.createElement('div', { className: 'admin-form-group' },
          React.createElement('label', { className: 'admin-form-label' }, '名称 (name)'),
          React.createElement('input', { className: 'admin-form-input', value: form.name, onChange: function(e) { setForm(function(f) { return { ...f, name: e.target.value }; }); }, placeholder: 'server_name（唯一标识）' })
        ),
        React.createElement('div', { className: 'admin-form-group' },
          React.createElement('label', { className: 'admin-form-label' }, '显示名称'),
          React.createElement('input', { className: 'admin-form-input', value: form.display_name, onChange: function(e) { setForm(function(f) { return { ...f, display_name: e.target.value }; }); }, placeholder: '显示给用户的名称' })
        ),
        React.createElement('div', { className: 'admin-form-group' },
          React.createElement('label', { className: 'admin-form-label' }, '描述'),
          React.createElement('input', { className: 'admin-form-input', value: form.description, onChange: function(e) { setForm(function(f) { return { ...f, description: e.target.value }; }); }, placeholder: '服务器描述' })
        ),
        React.createElement('div', { className: 'admin-form-group' },
          React.createElement('label', { className: 'admin-form-label' }, '类型'),
          React.createElement('select', { className: 'admin-select', value: form.type, onChange: function(e) { setForm(function(f) { return { ...f, type: e.target.value }; }); } },
            React.createElement('option', { value: 'stdio' }, 'stdio'),
            React.createElement('option', { value: 'sse' }, 'sse'),
            React.createElement('option', { value: 'http' }, 'http')
          )
        ),
        form.type === 'stdio' ? React.createElement(React.Fragment, null,
          React.createElement('div', { className: 'admin-form-group' },
            React.createElement('label', { className: 'admin-form-label' }, '命令 (command)'),
            React.createElement('input', { className: 'admin-form-input', value: form.command, onChange: function(e) { setForm(function(f) { return { ...f, command: e.target.value }; }); }, placeholder: 'node /path/to/server.js' })
          ),
          React.createElement('div', { className: 'admin-form-group' },
            React.createElement('label', { className: 'admin-form-label' }, '参数 (args, JSON)'),
            React.createElement('textarea', { className: 'admin-form-input', value: form.args, onChange: function(e) { setForm(function(f) { return { ...f, args: e.target.value }; }); }, placeholder: '["--port", "8080"]', rows: 3 })
          )
        ) : React.createElement('div', { className: 'admin-form-group' },
          React.createElement('label', { className: 'admin-form-label' }, 'URL'),
          React.createElement('input', { className: 'admin-form-input', value: form.url, onChange: function(e) { setForm(function(f) { return { ...f, url: e.target.value }; }); }, placeholder: 'http://localhost:8080/sse' })
        ),
        React.createElement('div', { className: 'modal-actions' },
          React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowModal(false); } }, '取消'),
          React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: saveServer, disabled: saving || !form.name },
            saving ? '保存中...' : (editingServer ? '保存' : '创建')
          )
        )
      )
    ) : null,
    // Delete confirmation
    deleteConfirm ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setDeleteConfirm(null); } },
      React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
        React.createElement('h3', null, '确认删除'),
        React.createElement('p', { style: { fontSize: 14, color: 'var(--text-secondary)', marginBottom: 16 } },
          '确定要删除 MCP 服务器 "' + (deleteConfirm.display_name || deleteConfirm.name) + '" 吗？此操作不可撤销。'
        ),
        React.createElement('div', { className: 'modal-actions' },
          React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setDeleteConfirm(null); } }, '取消'),
          React.createElement('button', { className: 'admin-btn admin-btn-danger', onClick: function() { deleteServer(deleteConfirm); } }, '确认删除')
        )
      )
    ) : null
  );
}

// =======================================================================
// McpEmployeeView
// =======================================================================
