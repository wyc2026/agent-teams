function ToolsPage({ authFetch, currentUser }) {
  var [tools, setTools] = useState([]);
  var [toolGroups, setToolGroups] = useState([]);
  var [loading, setLoading] = useState(true);
  var isAdmin = currentUser && currentUser.role_id === 'role-admin';
  var [searchText, setSearchText] = useState('');
  var [filterToolGroup, setFilterToolGroup] = useState('');

  var loadTools = useCallback(async function() {
    try {
      var res = await authFetch('/api/admin/tools');
      if (res.ok) {
        var data = await res.json();
        setTools(data.tools || []);
        setToolGroups(data.tool_groups || []);
      } else {
        setTools([]);
        setToolGroups([]);
      }
    } catch (e) {
      setTools([]);
      setToolGroups([]);
    }
    setLoading(false);
  }, [authFetch]);

  useEffect(function() { loadTools(); }, [loadTools]);

  var groupNames = {
    file: '文件工具',
    bash: '系统工具',
    hardware: '硬件工具',
    project: '项目管理工具',
  };

  var grouped = {};
  tools.forEach(function(t) {
    var g = t.group || 'other';
    if (!grouped[g]) grouped[g] = [];
    grouped[g].push(t);
  });

  if (loading) {
    return React.createElement('div', { style: { padding: 24, color: 'var(--text-secondary)' } }, '加载中...');
  }

  return React.createElement('div', { style: { padding: 24, height: '100%', overflow: 'auto' } },
    React.createElement('div', { className: 'page-header' },
      React.createElement('h2', null, '工具中心'),
      React.createElement('span', { style: { fontSize: 13, color: 'var(--text-muted)' } }, tools.length + ' 个工具')
    ),
    React.createElement('div', { style: { display: 'flex', gap: 8, marginBottom: 16 } },
      React.createElement('input', {
        type: 'text', placeholder: '搜索工具...', value: searchText,
        onChange: function(e) { setSearchText(e.target.value); },
        style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, flex: 1, maxWidth: 320, boxSizing: 'border-box', background: 'var(--bg)', color: 'var(--text)' }
      }),
      React.createElement('select', {
        value: filterToolGroup,
        onChange: function(e) { setFilterToolGroup(e.target.value); },
        style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
      },
        React.createElement('option', { value: '' }, '全部分组'),
        Object.keys(groupNames).map(function(g) {
          return React.createElement('option', { key: g, value: g }, groupNames[g]);
        })
      )
    ),
    tools.length === 0
      ? React.createElement('div', { style: { padding: 40, textAlign: 'center', color: 'var(--text-muted)' } }, '暂无可用工具')
      : React.createElement('div', null,
          Object.keys(grouped).filter(function(g) { return !filterToolGroup || g === filterToolGroup; }).map(function(g) {
            var groupLabel = groupNames[g] || g;
            var groupTools = grouped[g].filter(function(t) {
              if (!searchText) return true;
              var q = searchText.toLowerCase();
              return (t.display_name || t.name || '').toLowerCase().indexOf(q) >= 0;
            });
            if (groupTools.length === 0) return null;
            return React.createElement('div', { key: g, style: { marginBottom: 24 } },
              React.createElement('h3', { style: { fontSize: 14, fontWeight: 600, marginBottom: 10, color: 'var(--text-secondary)' } },
                groupLabel + ' (' + groupTools.length + ')'
              ),
              React.createElement('div', { className: 'tool-grid' },
                groupTools.map(function(t) {
                  var name = t.display_name || t.name || '未命名的工具';
                  var desc = t.name || '';
                  var disabled = t.disabled === true;
                  return React.createElement('div', { key: t.name, className: 'tool-card', style: disabled ? { opacity: 0.5 } : {} },
                    React.createElement('h4', null, name),
                    React.createElement('p', null, desc),
                    React.createElement('div', { style: { marginTop: 8, display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'space-between' } },
                      React.createElement('span', { style: { fontSize: 11, color: 'var(--text-muted)', background: 'var(--surface-secondary)', padding: '2px 6px', borderRadius: 4 } }, g),
                      isAdmin ? React.createElement('span', { style: { fontSize: 11, color: 'var(--text-muted)' } }, t.name) : null
                    )
                  );
                })
              )
            );
          })
        )
  );
}

// =======================================================================
// McpAdminView
// =======================================================================
