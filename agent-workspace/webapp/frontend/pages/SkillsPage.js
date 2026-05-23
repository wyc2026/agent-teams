function SkillsPage({ authFetch, currentUser }) {
  var [platformSkills, setPlatformSkills] = useState([]);
  var [userAccess, setUserAccess] = useState(null);
  var [loading, setLoading] = useState(true);
  var [pendingRequests, setPendingRequests] = useState([]);
  var [showAddModal, setShowAddModal] = useState(false);
  var [addForm, setAddForm] = useState({ name: '', description: '', category: 'custom' });
  var [searchText, setSearchText] = useState('');
  var [filterCategory, setFilterCategory] = useState('');
  var [saving, setSaving] = useState(false);
  var [requestingSkill, setRequestingSkill] = useState(null);
  var [denySkillId, setDenySkillId] = useState(null);
  var [denyNote, setDenyNote] = useState('');

  var isAdmin = currentUser && currentUser.role_id === 'role-admin';

  var loadData = useCallback(async function() {
    try {
      var res = await authFetch('/api/skills/user-access');
      if (res.ok) {
        var data = await res.json();
        setPlatformSkills(data.platform_skills || []);
        setUserAccess(data);
      }
      if (isAdmin) {
        var reqRes = await authFetch('/api/admin/skill-requests');
        if (reqRes.ok) {
          var reqData = await reqRes.json();
          setPendingRequests(reqData.requests || []);
        }
      }
    } catch (e) {}
    setLoading(false);
  }, [authFetch, isAdmin]);

  useEffect(function() { loadData(); }, [loadData]);

  var handleRequestSkill = async function(skillName) {
    setRequestingSkill(skillName);
    try {
      await authFetch('/api/skills/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skill_name: skillName }),
      });
      loadData();
    } catch (e) {}
    setRequestingSkill(null);
  };

  var handleToggleSkill = async function(skillName, enabled) {
    try {
      await authFetch('/api/admin/skills/' + encodeURIComponent(skillName), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !enabled }),
      });
      loadData();
    } catch (e) {}
  };

  var handleApproveRequest = async function(requestId) {
    try {
      await authFetch('/api/admin/skill-requests/' + requestId + '/approve', {
        method: 'PUT',
      });
      loadData();
    } catch (e) {}
  };

  var handleDenyRequest = async function(requestId) {
    try {
      await authFetch('/api/admin/skill-requests/' + requestId + '/deny', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: denyNote }),
      });
      setDenySkillId(null);
      setDenyNote('');
      loadData();
    } catch (e) {}
  };

  var handleAddSkill = async function() {
    if (!addForm.name.trim()) return;
    setSaving(true);
    try {
      await authFetch('/api/admin/skills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(addForm),
      });
      setShowAddModal(false);
      setAddForm({ name: '', description: '', category: 'custom' });
      loadData();
    } catch (e) {}
    setSaving(false);
  };

  if (loading) {
    return React.createElement('div', { style: { padding: 24, color: 'var(--text-secondary)' } }, '加载中...');
  }

  var filteredSkills = platformSkills.filter(function(s) {
    if (filterCategory && (s.category || '') !== filterCategory) return false;
    if (!searchText) return true;
    var name = (s.name || '').toLowerCase();
    var desc = (s.description || '').toLowerCase();
    var cat = (s.category || '').toLowerCase();
    var q = searchText.toLowerCase();
    return name.indexOf(q) >= 0 || desc.indexOf(q) >= 0 || cat.indexOf(q) >= 0;
  });
  return React.createElement('div', { style: { padding: 24, height: '100%', overflow: 'auto' } },
    // ── Header ──
    React.createElement('div', { className: 'page-header' },
      React.createElement('h2', null, '技能中心'),
      React.createElement('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
        React.createElement('span', { style: { fontSize: 13, color: 'var(--text-muted)' } }, platformSkills.length + ' 个平台技能'),
        isAdmin ? React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: function() { setShowAddModal(true); } }, '+ 添加技能') : null
      )
    ),
    React.createElement('div', { style: { display: 'flex', gap: 8, marginBottom: 16 } },
      React.createElement('input', {
        type: 'text', placeholder: '搜索技能...', value: searchText,
        onChange: function(e) { setSearchText(e.target.value); },
        style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, flex: 1, maxWidth: 320, boxSizing: 'border-box', background: 'var(--bg)', color: 'var(--text)' }
      }),
      React.createElement('select', {
        value: filterCategory,
        onChange: function(e) { setFilterCategory(e.target.value); },
        style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
      },
        React.createElement('option', { value: '' }, '全部分类'),
        React.createElement('option', { value: 'custom' }, '自定义'),
        React.createElement('option', { value: 'builtin' }, '内置')
      )
    ),

    isAdmin && pendingRequests.length > 0
      ? React.createElement('div', { style: { marginBottom: 24 } },
          React.createElement('h3', { style: { fontSize: 14, fontWeight: 600, marginBottom: 10, color: 'var(--text-secondary)' } }, '待审批请求 (' + pendingRequests.length + ')'),
          React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
            pendingRequests.map(function(r) {
              return React.createElement('div', { key: r.id, style: { background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
                React.createElement('div', null,
                  React.createElement('span', { style: { fontWeight: 500, fontSize: 14 } }, r.skill_name),
                  React.createElement('span', { style: { fontSize: 12, color: 'var(--text-muted)', marginLeft: 8 } }, '— ' + (r.user_display_name || r.user_id)),
                  React.createElement('span', { style: { fontSize: 11, color: 'var(--text-muted)', marginLeft: 8 } }, r.created_at ? r.created_at.slice(0, 10) : '')
                ),
                React.createElement('div', { style: { display: 'flex', gap: 6 } },
                  React.createElement('button', { className: 'admin-btn', style: { background: '#16a34a', color: 'white', fontSize: 12, padding: '4px 12px' }, onClick: function() { handleApproveRequest(r.id); } }, '批准'),
                  denySkillId === r.id
                    ? React.createElement('div', { style: { display: 'flex', gap: 4, alignItems: 'center' } },
                        React.createElement('input', { style: { width: 120, padding: '4px 8px', fontSize: 12, border: '1px solid var(--border)', borderRadius: 4 }, placeholder: '拒绝原因', value: denyNote, onChange: function(e) { setDenyNote(e.target.value); } }),
                        React.createElement('button', { className: 'admin-btn', style: { background: '#dc2626', color: 'white', fontSize: 12, padding: '4px 12px' }, onClick: function() { handleDenyRequest(r.id); } }, '确认'),
                        React.createElement('button', { className: 'admin-btn admin-btn-secondary', style: { fontSize: 12, padding: '4px 12px' }, onClick: function() { setDenySkillId(null); setDenyNote(''); } }, '取消')
                      )
                    : React.createElement('button', { className: 'admin-btn admin-btn-danger', style: { fontSize: 12, padding: '4px 12px' }, onClick: function() { setDenySkillId(r.id); setDenyNote(''); } }, '拒绝')
                )
              );
            })
          )
        )
      : null,

    // ── Platform Skills (with "我的技能" tags) ──
    React.createElement('h3', { style: { fontSize: 14, fontWeight: 600, marginBottom: 10 } }, '平台技能'),
    filteredSkills.length === 0
      ? React.createElement('div', { style: { padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, background: 'var(--surface)', borderRadius: 8, border: '1px solid var(--border)' } },
          '暂无可用的平台技能'
        )
      : React.createElement('div', { className: 'skill-grid' },
          filteredSkills.map(function(s) {
            var name = s.name || '未命名技能';
            var desc = s.description || '暂无描述';
            var userStatus = s.user_status || 'none';
            var isMySkill = userStatus === 'accessible';

            var actionBtn;
            if (isMySkill) {
              actionBtn = null;
            } else if (userStatus === 'none') {
              actionBtn = React.createElement('button', {
                className: 'admin-btn admin-btn-primary',
                style: { fontSize: 12, padding: '4px 12px' },
                onClick: function() { handleRequestSkill(name); },
                disabled: requestingSkill === name
              }, requestingSkill === name ? '申请中...' : '申请');
            } else if (userStatus === 'pending') {
              actionBtn = React.createElement('span', { style: { fontSize: 12, color: '#92400e', background: '#fef3c7', padding: '4px 10px', borderRadius: 4, display: 'inline-block' } }, '已申请，待审批');
            } else if (userStatus === 'denied') {
              actionBtn = React.createElement('span', { style: { fontSize: 12, color: '#991b1b', background: '#fef2f2', padding: '4px 10px', borderRadius: 4, display: 'inline-block' } }, '已拒绝');
            } else if (userStatus === 'approved') {
              actionBtn = React.createElement('span', { style: { fontSize: 12, color: '#166534', background: '#dcfce7', padding: '4px 10px', borderRadius: 4, display: 'inline-block' } }, '已授权');
            }

            return React.createElement('div', { key: name, className: 'skill-card' + (isMySkill ? '' : ''), style: isMySkill ? { borderLeft: '3px solid #16a34a' } : {} },
              React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 } },
                React.createElement('h4', { style: { margin: 0 } }, name),
                isMySkill ? React.createElement('span', { style: { fontSize: 11, background: '#dcfce7', color: '#166534', padding: '2px 6px', borderRadius: 4 } }, '我的技能') : null,
                React.createElement('span', { style: { fontSize: 11, color: 'var(--text-muted)', background: 'var(--surface-secondary)', padding: '2px 6px', borderRadius: 4 } }, s.category || 'public')
              ),
              React.createElement('p', null, desc),
              React.createElement('div', { style: { marginTop: 8, display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'space-between' } },
                React.createElement('div', null,
                  isAdmin ? React.createElement('label', { className: 'admin-form-checkbox', style: { fontSize: 12 } },
                    React.createElement('input', { type: 'checkbox', checked: s.enabled !== false, onChange: function() { handleToggleSkill(name, s.enabled !== false); } }),
                    ' 启用'
                  ) : null
                ),
                actionBtn || null
              )
            );
          })
        ),

    // ── Add Skill Modal ──
    showAddModal ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setShowAddModal(false); } },
      React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
        React.createElement('h3', null, '添加技能'),
        React.createElement('div', { className: 'admin-form-group' },
          React.createElement('label', { className: 'admin-form-label' }, '技能名称'),
          React.createElement('input', { className: 'admin-form-input', placeholder: '例如: data-analysis', value: addForm.name, onChange: function(e) { setAddForm({ ...addForm, name: e.target.value }); } })
        ),
        React.createElement('div', { className: 'admin-form-group' },
          React.createElement('label', { className: 'admin-form-label' }, '描述'),
          React.createElement('textarea', { className: 'admin-form-input', style: { minHeight: 80, resize: 'vertical' }, placeholder: '技能描述...', value: addForm.description, onChange: function(e) { setAddForm({ ...addForm, description: e.target.value }); } })
        ),
        React.createElement('div', { className: 'admin-form-group' },
          React.createElement('label', { className: 'admin-form-label' }, '分类'),
          React.createElement('select', { className: 'admin-form-input', value: addForm.category, onChange: function(e) { setAddForm({ ...addForm, category: e.target.value }); } },
            React.createElement('option', { value: 'custom' }, '自定义 (custom)'),
            React.createElement('option', { value: 'public' }, '公开 (public)')
          )
        ),
        React.createElement('div', { className: 'modal-actions' },
          React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowAddModal(false); } }, '取消'),
          React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: handleAddSkill, disabled: saving || !addForm.name.trim() }, saving ? '创建中...' : '创建')
        )
      )
    ) : null
  );
}

// =======================================================================
// ToolsPage
// =======================================================================
