function AdminRoles({ authFetch }) {
  const [roles, setRoles] = useState([]);
  const [skills, setSkills] = useState([]);
  const [tools, setTools] = useState([]);
  const [editingRole, setEditingRole] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', description: '' });
  const [roleSkills, setRoleSkills] = useState([]);
  const [roleTools, setRoleTools] = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ name: '', description: '' });
  const [saving, setSaving] = useState(false);
  var [searchText, setSearchText] = useState('');
  var [filterType, setFilterType] = useState('');

  useEffect(function() {
    loadRoles();
    loadSkills();
    loadTools();
  }, []);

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

  const loadRoleDetail = async function(roleId) {
    try {
      var res = await authFetch('/api/admin/roles/' + roleId);
      var data = await res.json();
      var role = data.role || data;
      setEditingRole(role);
      setEditForm({
        name: role.name || role.role_name || '',
        description: role.description || '',
      });
    } catch (e) {}
    try {
      var res2 = await authFetch('/api/admin/roles/' + roleId + '/skills');
      var data2 = await res2.json();
      setRoleSkills(data2.skill_ids || data2 || []);
    } catch (e) { setRoleSkills([]); }
    try {
      var res3 = await authFetch('/api/admin/roles/' + roleId + '/tools');
      var data3 = await res3.json();
      setRoleTools(data3.tool_ids || data3 || []);
    } catch (e) { setRoleTools([]); }
  };

  const saveRole = async function() {
    if (!editingRole) return;
    setSaving(true);
    try {
      var rid = editingRole.id || editingRole.role_id;
      await authFetch('/api/admin/roles/' + rid, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      });
      await authFetch('/api/admin/roles/' + rid + '/skills', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skill_ids: roleSkills }),
      });
      await authFetch('/api/admin/roles/' + rid + '/tools', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool_ids: roleTools }),
      });
      loadRoles();
    } catch (e) {}
    setSaving(false);
  };

  const createRole = async function() {
    if (!createForm.name) return;
    setSaving(true);
    try {
      await authFetch('/api/admin/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createForm),
      });
      setShowCreate(false);
      setCreateForm({ name: '', description: '' });
      loadRoles();
    } catch (e) {}
    setSaving(false);
  };

  var toggleSkill = function(skillId) {
    setRoleSkills(function(prev) {
      return prev.indexOf(skillId) >= 0 ? prev.filter(function(id) { return id !== skillId; }) : [...prev, skillId];
    });
  };

  var toggleTool = function(toolId) {
    setRoleTools(function(prev) {
      return prev.indexOf(toolId) >= 0 ? prev.filter(function(id) { return id !== toolId; }) : [...prev, toolId];
    });
  };

  // When showing role list (no editing)
  if (!editingRole) {
    return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
      React.createElement('div', { style: { padding: '16px 16px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
        React.createElement('h3', { style: { fontSize: 15, fontWeight: 600 } }, '角色管理'),
        React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: function() { setShowCreate(true); } }, '+ 创建角色')
      ),
      React.createElement('div', { style: { flex: 1, overflow: 'auto' } },
        React.createElement('div', { style: { display: 'flex', gap: 8, padding: '0 16px 12px' } },
          React.createElement('input', {
            type: 'text', placeholder: '搜索角色...', value: searchText,
            onChange: function(e) { setSearchText(e.target.value); },
            style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, flex: 1, maxWidth: 320, boxSizing: 'border-box', background: 'var(--bg)', color: 'var(--text)' }
          }),
          React.createElement('select', {
            value: filterType,
            onChange: function(e) { setFilterType(e.target.value); },
            style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
          },
            React.createElement('option', { value: '' }, '全部类型'),
            React.createElement('option', { value: 'builtin' }, '内置'),
            React.createElement('option', { value: 'custom' }, '自定义')
          )
        ),
        React.createElement('div', { className: 'role-cards' },
          roles.length === 0
            ? React.createElement('div', { style: { gridColumn: '1 / -1', textAlign: 'center', color: 'var(--text-muted)', padding: 40 } }, '暂无角色')
            : roles.filter(function(r) {
                if (filterType === 'builtin' && !r.is_builtin) return false;
                if (filterType === 'custom' && r.is_builtin) return false;
                if (!searchText) return true;
                var name = (r.name || r.role_name || '').toLowerCase();
                var desc = (r.description || '').toLowerCase();
                var q = searchText.toLowerCase();
                return name.indexOf(q) >= 0 || desc.indexOf(q) >= 0;
              }).map(function(r) {
                var rid = r.id || r.role_id;
                return React.createElement('div', {
                  key: rid,
                  className: 'role-card',
                  onClick: function() { loadRoleDetail(rid); }
                },
                  React.createElement('div', { className: 'role-name' }, r.name || r.role_name || ''),
                  React.createElement('div', { className: 'role-desc' }, r.description || '暂无描述'),
                  React.createElement('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                    React.createElement('span', { className: 'role-tag' + (r.is_builtin ? ' builtin' : '') },
                      r.is_builtin ? '内置' : '自定义'
                    ),
                    r.username ? React.createElement('span', { className: 'role-tag' }, r.username) : null
                  )
                );
              })
        )
      ),
      // Create role dialog
      showCreate ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setShowCreate(false); } },
        React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
          React.createElement('h3', null, '创建角色'),
          React.createElement('div', { className: 'admin-form-group' },
            React.createElement('label', { className: 'admin-form-label' }, '角色名称'),
            React.createElement('input', { className: 'admin-form-input', value: createForm.name, onChange: function(e) { setCreateForm(function(f) { return { ...f, name: e.target.value }; }); }, placeholder: '输入角色名称' })
          ),
          React.createElement('div', { className: 'admin-form-group' },
            React.createElement('label', { className: 'admin-form-label' }, '描述'),
            React.createElement('input', { className: 'admin-form-input', value: createForm.description, onChange: function(e) { setCreateForm(function(f) { return { ...f, description: e.target.value }; }); }, placeholder: '输入角色描述' })
          ),
          React.createElement('div', { className: 'modal-actions' },
            React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowCreate(false); } }, '取消'),
            React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: createRole, disabled: saving || !createForm.name },
              saving ? '创建中...' : '创建'
            )
          )
        )
      ) : null
    );
  }

  // Role editing view
  var rid = editingRole.id || editingRole.role_id;
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', padding: '16px' } },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 } },
      React.createElement('button', {
        className: 'admin-btn admin-btn-secondary',
        onClick: function() { setEditingRole(null); }
      }, '← 返回'),
      React.createElement('h3', { style: { fontSize: 16, fontWeight: 600 } }, '编辑角色')
    ),
    React.createElement('div', { className: 'admin-form', style: { maxWidth: 'none' } },
      React.createElement('div', { style: { display: 'flex', gap: 24, flexWrap: 'wrap' } },
        React.createElement('div', { style: { flex: 1, minWidth: 300 } },
          React.createElement('div', { className: 'admin-form-group' },
            React.createElement('label', { className: 'admin-form-label' }, '角色名称'),
            React.createElement('input', { className: 'admin-form-input', value: editForm.name, onChange: function(e) { setEditForm(function(f) { return { ...f, name: e.target.value }; }); } })
          ),
          React.createElement('div', { className: 'admin-form-group' },
            React.createElement('label', { className: 'admin-form-label' }, '描述'),
            React.createElement('input', { className: 'admin-form-input', value: editForm.description, onChange: function(e) { setEditForm(function(f) { return { ...f, description: e.target.value }; }); } })
          ),
          editingRole.is_builtin ? React.createElement('div', { className: 'role-tag builtin', style: { display: 'inline-block', marginBottom: 12 } }, '内置角色') : null
        ),
        React.createElement('div', { style: { flex: 1, minWidth: 300 } },
          React.createElement('h4', { style: { fontSize: 14, fontWeight: 600, marginBottom: 8 } }, '角色技能'),
          React.createElement('div', { className: 'admin-checkbox-grid' },
            skills.length === 0
              ? React.createElement('div', { style: { color: 'var(--text-muted)', fontSize: 13 } }, '暂无')
              : skills.map(function(s) {
                  var sid = s.id || s.skill_id;
                  return React.createElement('label', { key: sid, className: 'admin-checkbox-item' },
                    React.createElement('input', { type: 'checkbox', checked: roleSkills.indexOf(sid) >= 0, onChange: function() { toggleSkill(sid); } }),
                    s.name || s.skill_name || ''
                  );
                })
          ),
          React.createElement('div', { style: { marginTop: 16 } },
            React.createElement('h4', { style: { fontSize: 14, fontWeight: 600, marginBottom: 8 } }, '角色工具'),
            React.createElement('div', { className: 'admin-checkbox-grid' },
              tools.length === 0
                ? React.createElement('div', { style: { color: 'var(--text-muted)', fontSize: 13 } }, '暂无')
                : tools.map(function(t) {
                    var tid = t.id || t.tool_id;
                    return React.createElement('label', { key: tid, className: 'admin-checkbox-item' },
                      React.createElement('input', { type: 'checkbox', checked: roleTools.indexOf(tid) >= 0, onChange: function() { toggleTool(tid); } }),
                      t.name || t.tool_name || ''
                    );
                  })
            )
          )
        )
      ),
      React.createElement('div', { style: { marginTop: 20, display: 'flex', gap: 8 } },
        React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: saveRole, disabled: saving },
          saving ? '保存中...' : '保存角色'
        ),
        React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setEditingRole(null); } }, '取消')
      )
    )
  );
}

// =======================================================================
// TasksPage
// =======================================================================
