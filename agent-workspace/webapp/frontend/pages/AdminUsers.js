function AdminUsers({ authFetch, currentUser }) {
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedUser, setSelectedUser] = useState(null);
  const [activeTab, setActiveTab] = useState('basic');
  const [skills, setSkills] = useState([]);
  const [tools, setTools] = useState([]);
  const [mcpServers, setMcpServers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ username: '', password: '', display_name: '', role_id: '' });
  const [saving, setSaving] = useState(false);
  var [searchText, setSearchText] = useState('');
  var [filterRole, setFilterRole] = useState('');
  var [mainTab, setMainTab] = useState('users');
  var [userAgents, setUserAgents] = useState([]);

  // Editable user fields
  const [editForm, setEditForm] = useState({ display_name: '', email: '', role_id: '', is_active: true });
  const [userSkills, setUserSkills] = useState([]);
  const [userTools, setUserTools] = useState([]);
  const [userMcp, setUserMcp] = useState([]);

  useEffect(function() {
    loadUsers();
    loadRoles();
    loadSkills();
    loadTools();
    loadMcpServers();
  }, []);

  const loadUsers = async function() {
    try {
      var res = await authFetch('/api/admin/users');
      var data = await res.json();
      setUsers(Array.isArray(data) ? data : (Array.isArray(data.users) ? data.users : []));
    } catch (e) {}
    setLoading(false);
  };

  const loadRoles = async function() {
    try {
      var res = await authFetch('/api/admin/roles');
      var data = await res.json();
      setRoles(Array.isArray(data) ? data : (Array.isArray(data.roles) ? data.roles : []));
    } catch (e) {}
  };

  const loadSkills = async function() {
    try {
      var res = await authFetch('/api/admin/skills');
      var data = await res.json();
      setSkills(Array.isArray(data) ? data : (Array.isArray(data.skills) ? data.skills : []));
    } catch (e) {}
  };

  const loadTools = async function() {
    try {
      var res = await authFetch('/api/admin/tools');
      var data = await res.json();
      setTools(Array.isArray(data) ? data : (Array.isArray(data.tools) ? data.tools : []));
    } catch (e) {}
  };

  const loadMcpServers = async function() {
    try {
      var res = await authFetch('/api/admin/mcp-servers');
      var data = await res.json();
      setMcpServers(data.mcp_servers || data || []);
    } catch (e) {}
  };

  useEffect(function() {
    if (!selectedId) { setSelectedUser(null); return; }
    (async function() {
      try {
        var res = await authFetch('/api/admin/users/' + selectedId);
        var data = await res.json();
        var user = data.user || data;
        setSelectedUser(user);
        setEditForm({
          display_name: user.display_name || '',
          email: user.email || '',
          role_id: user.role_id || '',
          is_active: user.is_active !== false,
        });
      } catch (e) {}
    })();
  }, [selectedId]);

  const loadUserSkills = async function(userId) {
    try {
      var res = await authFetch('/api/admin/users/' + userId + '/skills');
      var data = await res.json();
      setUserSkills(data.skill_ids || data || []);
    } catch (e) { setUserSkills([]); }
  };

  const loadUserTools = async function(userId) {
    try {
      var res = await authFetch('/api/admin/users/' + userId + '/tools');
      var data = await res.json();
      setUserTools(data.tool_ids || data || []);
    } catch (e) { setUserTools([]); }
  };

  const loadUserMcp = async function(userId) {
    try {
      var res = await authFetch('/api/admin/users/' + userId + '/mcp-grants');
      var data = await res.json();
      setUserMcp(data.mcp_server_ids || data || []);
    } catch (e) { setUserMcp([]); }
  };

  useEffect(function() {
    if (!selectedId) return;
    if (activeTab === 'skills') loadUserSkills(selectedId);
    else if (activeTab === 'tools') loadUserTools(selectedId);
    else if (activeTab === 'mcp') loadUserMcp(selectedId);
    else if (activeTab === 'agents') loadUserAgents(selectedId);
  }, [selectedId, activeTab]);

  const loadUserAgents = async function(userId) {
    try {
      var res = await authFetch('/api/admin/users/' + userId + '/agents');
      var data = await res.json();
      setUserAgents(data.agents || []);
    } catch (e) { setUserAgents([]); }
  };

  const saveUser = async function() {
    setSaving(true);
    try {
      var res = await authFetch('/api/admin/users/' + selectedId, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      });
      if (res.ok) {
        var data = await res.json();
        setSelectedUser(data.user || data);
        loadUsers();
      }
    } catch (e) {}
    setSaving(false);
  };

  const saveUserSkills = async function() {
    try {
      await authFetch('/api/admin/users/' + selectedId + '/skills', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skill_ids: userSkills }),
      });
    } catch (e) {}
  };

  const saveUserTools = async function() {
    try {
      await authFetch('/api/admin/users/' + selectedId + '/tools', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool_ids: userTools }),
      });
    } catch (e) {}
  };

  const saveUserMcp = async function() {
    try {
      await authFetch('/api/admin/users/' + selectedId + '/mcp-grants', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mcp_server_ids: userMcp }),
      });
    } catch (e) {}
  };

  const toggleSkill = function(skillId) {
    setUserSkills(function(prev) {
      return prev.indexOf(skillId) >= 0 ? prev.filter(function(id) { return id !== skillId; }) : [...prev, skillId];
    });
  };

  const toggleTool = function(toolId) {
    setUserTools(function(prev) {
      return prev.indexOf(toolId) >= 0 ? prev.filter(function(id) { return id !== toolId; }) : [...prev, toolId];
    });
  };

  const toggleMcp = function(serverId) {
    setUserMcp(function(prev) {
      return prev.indexOf(serverId) >= 0 ? prev.filter(function(id) { return id !== serverId; }) : [...prev, serverId];
    });
  };

  const createUser = async function() {
    if (!createForm.username || !createForm.password) return;
    setSaving(true);
    try {
      var res = await authFetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createForm),
      });
      if (res.ok) {
        setShowCreate(false);
        setCreateForm({ username: '', password: '', display_name: '', role_id: '' });
        loadUsers();
      }
    } catch (e) {}
    setSaving(false);
  };

  if (loading) {
    return React.createElement('div', { style: { padding: 24, color: 'var(--text-secondary)' } }, '加载中...');
  }

  // List view: tabs + user cards or agent management
  if (!selectedId) {
    return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
      React.createElement('div', { className: 'admin-tabs', style: { padding: '16px 16px 0', borderBottom: '1px solid var(--border)', marginBottom: 0 } },
        React.createElement('div', { className: 'admin-tab' + (mainTab === 'users' ? ' active' : ''), onClick: function() { setMainTab('users'); } }, '员工管理'),
        React.createElement('div', { className: 'admin-tab' + (mainTab === 'agents' ? ' active' : ''), onClick: function() { setMainTab('agents'); } }, '智能体管理')
      ),
      mainTab === 'agents'
        ? React.createElement(AdminAgents, { authFetch: authFetch, currentUser: currentUser })
        : React.createElement(React.Fragment, null,
            React.createElement('div', { style: { padding: '16px 16px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
              React.createElement('h3', { style: { fontSize: 15, fontWeight: 600 } }, '员工管理'),
              React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: function() { setShowCreate(true); } }, '+ 创建用户')
            ),
            React.createElement('div', { style: { flex: 1, overflow: 'auto' } },
              React.createElement('div', { style: { display: 'flex', gap: 8, padding: '0 16px 12px' } },
                React.createElement('input', {
                  type: 'text', placeholder: '搜索用户...', value: searchText,
                  onChange: function(e) { setSearchText(e.target.value); },
                  style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, flex: 1, maxWidth: 320, boxSizing: 'border-box', background: 'var(--bg)', color: 'var(--text)' }
                }),
                React.createElement('select', {
                  value: filterRole,
                  onChange: function(e) { setFilterRole(e.target.value); },
                  style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
                },
                  React.createElement('option', { value: '' }, '全部角色'),
                  roles.map(function(r) {
                    return React.createElement('option', { key: r.id || r.role_id, value: r.id || r.role_id }, r.name || r.role_name || r.role_id);
                  })
                )
              ),
              React.createElement('div', { className: 'role-cards' },
                users.length === 0
                  ? React.createElement('div', { style: { gridColumn: '1 / -1', textAlign: 'center', color: 'var(--text-muted)', padding: 40 } }, '暂无用户')
                  : users.filter(function(u) {
                      if (filterRole && (u.role_id || u.role) !== filterRole) return false;
                      if (!searchText) return true;
                      var name = (u.display_name || '').toLowerCase();
                      var username = (u.username || '').toLowerCase();
                      var q = searchText.toLowerCase();
                      return name.indexOf(q) >= 0 || username.indexOf(q) >= 0;
                    }).map(function(u) {
                      var uid = u.id || u.user_id;
                      return React.createElement('div', {
                        key: uid,
                        className: 'role-card',
                        onClick: function() { setSelectedId(uid); }
                      },
                        React.createElement('div', { className: 'role-name' }, u.display_name || u.username || ''),
                        React.createElement('div', { className: 'role-desc' }, u.username + (u.role_name ? ' · ' + u.role_name : '')),
                        React.createElement('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                          React.createElement('span', { className: 'role-tag' + (u.is_active !== false ? '' : '') },
                            u.is_active !== false ? '激活' : '已禁用'
                          ),
                          u.role_name ? React.createElement('span', { className: 'role-tag' }, u.role_name) : null
                        )
                      );
                    })
              )
            ),
            // Create user dialog
            showCreate ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setShowCreate(false); } },
              React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
                React.createElement('h3', null, '创建用户'),
                React.createElement('div', { className: 'admin-form-group' },
                  React.createElement('label', { className: 'admin-form-label' }, '用户名'),
                  React.createElement('input', { className: 'admin-form-input', value: createForm.username, onChange: function(e) { setCreateForm(function(f) { return { ...f, username: e.target.value }; }); }, placeholder: '输入用户名' })
                ),
                React.createElement('div', { className: 'admin-form-group' },
                  React.createElement('label', { className: 'admin-form-label' }, '密码'),
                  React.createElement('input', { className: 'admin-form-input', type: 'password', value: createForm.password, onChange: function(e) { setCreateForm(function(f) { return { ...f, password: e.target.value }; }); }, placeholder: '输入密码' })
                ),
                React.createElement('div', { className: 'admin-form-group' },
                  React.createElement('label', { className: 'admin-form-label' }, '显示名称'),
                  React.createElement('input', { className: 'admin-form-input', value: createForm.display_name, onChange: function(e) { setCreateForm(function(f) { return { ...f, display_name: e.target.value }; }); }, placeholder: '输入显示名称' })
                ),
                React.createElement('div', { className: 'admin-form-group' },
                  React.createElement('label', { className: 'admin-form-label' }, '角色'),
                  React.createElement('select', { className: 'admin-select', value: createForm.role_id, onChange: function(e) { setCreateForm(function(f) { return { ...f, role_id: e.target.value }; }); } },
                    React.createElement('option', { value: '' }, '请选择角色'),
                    roles.map(function(r) {
                      var rid = r.id || r.role_id;
                      return React.createElement('option', { key: rid, value: rid }, r.name || r.role_name || '');
                    })
                  )
                ),
                React.createElement('div', { className: 'modal-actions' },
                  React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowCreate(false); } }, '取消'),
                  React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: createUser, disabled: saving || !createForm.username || !createForm.password },
                    saving ? '创建中...' : '创建'
                  )
                )
              )
            ) : null
          )
    );
  }

  // Detail view: editing user + agent sub-tab
  var renderDetailBasic = function() {
    return React.createElement('div', { className: 'admin-form', style: { maxWidth: 'none' } },
      React.createElement('div', { style: { display: 'flex', gap: 24, flexWrap: 'wrap' } },
        React.createElement('div', { style: { flex: 1, minWidth: 300 } },
          React.createElement('div', { className: 'admin-form-group' },
            React.createElement('label', { className: 'admin-form-label' }, '显示名称'),
            React.createElement('input', { className: 'admin-form-input', value: editForm.display_name, onChange: function(e) { setEditForm(function(f) { return { ...f, display_name: e.target.value }; }); } })
          ),
          React.createElement('div', { className: 'admin-form-group' },
            React.createElement('label', { className: 'admin-form-label' }, '邮箱'),
            React.createElement('input', { className: 'admin-form-input', value: editForm.email, onChange: function(e) { setEditForm(function(f) { return { ...f, email: e.target.value }; }); } })
          ),
          React.createElement('div', { className: 'admin-form-group' },
            React.createElement('label', { className: 'admin-form-label' }, '角色'),
            React.createElement('select', { className: 'admin-select', value: editForm.role_id, onChange: function(e) { setEditForm(function(f) { return { ...f, role_id: e.target.value }; }); } },
              React.createElement('option', { value: '' }, '请选择角色'),
              roles.map(function(r) {
                var rid = r.id || r.role_id;
                return React.createElement('option', { key: rid, value: rid }, r.name || r.role_name || '');
              })
            )
          ),
          React.createElement('div', { className: 'admin-form-group' },
            React.createElement('label', { className: 'admin-form-checkbox' },
              React.createElement('input', { type: 'checkbox', checked: editForm.is_active, onChange: function(e) { setEditForm(function(f) { return { ...f, is_active: e.target.checked }; }); } }),
              ' 激活'
            )
          ),
          React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: saveUser, disabled: saving },
            saving ? '保存中...' : '保存基本信息'
          )
        ),
        React.createElement('div', { style: { flex: 1, minWidth: 300 } },
          React.createElement('h4', { style: { fontSize: 14, fontWeight: 600, marginBottom: 8 } }, '用户技能'),
          React.createElement('div', { className: 'admin-checkbox-grid' },
            skills.length === 0
              ? React.createElement('div', { style: { color: 'var(--text-muted)', fontSize: 13 } }, '暂无可用技能')
              : skills.map(function(s) {
                  var sid = s.id || s.skill_id;
                  return React.createElement('label', { key: sid, className: 'admin-checkbox-item' },
                    React.createElement('input', { type: 'checkbox', checked: userSkills.indexOf(sid) >= 0, onChange: function() { toggleSkill(sid); } }),
                    s.name || s.skill_name || ''
                  );
                })
          ),
          React.createElement('div', { style: { marginTop: 16 } },
            React.createElement('h4', { style: { fontSize: 14, fontWeight: 600, marginBottom: 8 } }, '用户工具'),
            React.createElement('div', { className: 'admin-checkbox-grid' },
              tools.length === 0
                ? React.createElement('div', { style: { color: 'var(--text-muted)', fontSize: 13 } }, '暂无可用工具')
                : tools.map(function(t) {
                    var tid = t.id || t.tool_id;
                    return React.createElement('label', { key: tid, className: 'admin-checkbox-item' },
                      React.createElement('input', { type: 'checkbox', checked: userTools.indexOf(tid) >= 0, onChange: function() { toggleTool(tid); } }),
                      t.name || t.tool_name || ''
                    );
                  })
            )
          ),
          React.createElement('div', { style: { marginTop: 16 } },
            React.createElement('h4', { style: { fontSize: 14, fontWeight: 600, marginBottom: 8 } }, 'MCP 授权'),
            React.createElement('div', { className: 'admin-checkbox-grid' },
              mcpServers.length === 0
                ? React.createElement('div', { style: { color: 'var(--text-muted)', fontSize: 13 } }, '暂无可用 MCP 服务器')
                : mcpServers.map(function(s) {
                    var sid = s.id || s.server_id;
                    return React.createElement('label', { key: sid, className: 'admin-checkbox-item' },
                      React.createElement('input', { type: 'checkbox', checked: userMcp.indexOf(sid) >= 0, onChange: function() { toggleMcp(sid); } }),
                      s.name || s.server_name || ''
                    );
                  })
            )
          ),
          React.createElement('div', { style: { marginTop: 20, display: 'flex', gap: 8 } },
            React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: saveUserSkills }, '保存技能'),
            React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: saveUserTools }, '保存工具'),
            React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: saveUserMcp }, '保存 MCP')
          )
        )
      )
    );
  };

  var renderDetailAgents = function() {
    if (userAgents.length === 0) {
      return React.createElement('div', { style: { color: 'var(--text-muted)', textAlign: 'center', padding: 40 } }, '该员工暂无关联智能体');
    }
    return React.createElement('div', { className: 'role-cards', style: { padding: 0 } },
      userAgents.map(function(a) {
        var typeLabel = a.is_digital_twin ? '数字分身' : (a.is_public ? '公用' : '私有');
        var typeCls = a.is_digital_twin ? 'agent-type-twin' : (a.is_public ? 'agent-type-public' : 'agent-type-private');
        var statusLabel = a.is_active ? '已激活' : '已停用';
        var statusCls = a.is_active ? 'agent-status-active' : 'agent-status-inactive';
        return React.createElement('div', { key: a.id, className: 'role-card' },
          React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 } },
            React.createElement('span', { style: { fontSize: 24 } }, a.avatar || '🤖'),
            React.createElement('div', { style: { flex: 1, minWidth: 0 } },
              React.createElement('div', { className: 'role-name' }, a.name),
              React.createElement('div', { style: { fontSize: 12, color: 'var(--text-muted)' } }, a.description || '')
            )
          ),
          React.createElement('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 } },
            React.createElement('span', { className: 'agent-type-tag ' + typeCls }, typeLabel),
            React.createElement('span', { className: 'agent-status-tag ' + statusCls }, statusLabel)
          ),
          a.skills && a.skills.length > 0 ? React.createElement('div', { style: { fontSize: 12, color: 'var(--text-muted)', display: 'flex', gap: 4, flexWrap: 'wrap' } },
            a.skills.slice(0, 3).map(function(sk) {
              return React.createElement('span', { key: sk, style: { padding: '1px 6px', background: 'var(--surface-secondary)', borderRadius: 4, fontSize: 11 } }, sk);
            }),
            a.skills.length > 3 ? React.createElement('span', { style: { color: 'var(--text-muted)', fontSize: 11 } }, '+' + (a.skills.length - 3)) : null
          ) : React.createElement('div', { style: { fontSize: 12, color: 'var(--text-muted)' } }, '未配置技能')
        );
      })
    );
  };

  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', padding: '16px' } },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 } },
      React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setSelectedId(null); } }, '← 返回'),
      React.createElement('h3', { style: { fontSize: 16, fontWeight: 600 } }, selectedUser ? (selectedUser.display_name || selectedUser.username) : '加载中...')
    ),
    selectedUser
      ? React.createElement(React.Fragment, null,
          React.createElement('div', { className: 'admin-tabs', style: { marginBottom: 16 } },
            React.createElement('div', { className: 'admin-tab' + (activeTab === 'basic' ? ' active' : ''), onClick: function() { setActiveTab('basic'); } }, '基本信息'),
            React.createElement('div', { className: 'admin-tab' + (activeTab === 'agents' ? ' active' : ''), onClick: function() { setActiveTab('agents'); } }, '智能体')
          ),
          activeTab === 'basic' ? renderDetailBasic() : renderDetailAgents()
        )
      : React.createElement('div', { style: { color: 'var(--text-muted)', textAlign: 'center', marginTop: 40 } }, '加载中...')
  );
}

// =======================================================================
// AdminRoles
// =======================================================================
