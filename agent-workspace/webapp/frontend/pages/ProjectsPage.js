function ProjectsPage({ authFetch }) {
  var h = React.createElement;
  var [projects, setProjects] = useState([]);
  var [loading, setLoading] = useState(true);
  var [selectedProject, setSelectedProject] = useState(null);
  var [showCreate, setShowCreate] = useState(false);
  var [createForm, setCreateForm] = useState({ name: '', description: '' });
  // File management state
  var [message, setMessage] = useState(null);
  var cardFileInputRef = useRef(null);
  var [uploadProjectId, setUploadProjectId] = useState(null);
  var [editingProjectNameId, setEditingProjectNameId] = useState(null);
  var [editProjectNameValue, setEditProjectNameValue] = useState('');
  var [searchText, setSearchText] = useState('');
  var [filterType, setFilterType] = useState('');

  var editProjectName = async function(pid) {
    if (!editProjectNameValue.trim()) { setEditingProjectNameId(null); return; }
    try {
      await authFetch('/api/projects/' + pid, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: editProjectNameValue.trim() }),
      });
      setEditingProjectNameId(null);
      loadProjects();
    } catch (e) {}
  };

  var handleCardReport = async function(pid) {
    try {
      var res = await authFetch('/api/projects/' + pid + '/report');
      var data = await res.json();
      showMsg('报告生成成功: ' + (data.message || ''), 'success');
    } catch (e) {
      showMsg('报告生成功能将在后续版本中完善', 'info');
    }
  };

  var loadProjects = useCallback(async function() {
    try {
      var res = await authFetch('/api/projects');
      var data = await res.json();
      setProjects(data.projects || []);
    } catch (e) {}
    setLoading(false);
  }, [authFetch]);

  useEffect(function() { loadProjects(); }, [loadProjects]);

  var createProject = async function() {
    if (!createForm.name) return;
    try {
      await authFetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: createForm.name, description: createForm.description }),
      });
      setShowCreate(false);
      setCreateForm({ name: '', description: '' });
      loadProjects();
    } catch (e) {}
  };

  var showMsg = function(text, type) {
    setMessage({ text: text, type: type || 'info' });
    setTimeout(function() { setMessage(null); }, 2000);
  };

  var handleCardUpload = function(pid) {
    setUploadProjectId(pid);
    setTimeout(function() { cardFileInputRef.current && cardFileInputRef.current.click(); }, 50);
  };
  var doCardUpload = function(e) {
    var files = e.target.files;
    if (!files || !files.length || !uploadProjectId) return;
    var pid = uploadProjectId;
    var fd = new FormData();
    fd.append('file', files[0]);
    authFetch('/api/files/projects/' + pid + '/upload', { method: 'POST', body: fd }).then(function(r) {
      return r.json();
    }).then(function() {
      showMsg('上传成功', 'success');
      setUploadProjectId(null);
    }).catch(function() {
      showMsg('上传失败', 'error');
      setUploadProjectId(null);
    });
    e.target.value = '';
  };
  var downloadProjectFiles = function(pid, e) {
    if (e) e.stopPropagation();
    window.open('/api/files/projects/' + pid + '/download');
  };

  if (loading) {
    return React.createElement('div', { style: { padding: 24, color: 'var(--text-secondary)' } }, '加载中...');
  }

  if (selectedProject) {
    return React.createElement(ProjectDetailView, {
      project: selectedProject,
      authFetch: authFetch,
      onBack: function() { setSelectedProject(null); }
    });
  }

  var filteredProjects = projects.filter(function(p) {
    if (filterType && (p.project_type || '') !== filterType) return false;
    if (!searchText) return true;
    var q = searchText.toLowerCase();
    return (p.name || p.title || '').toLowerCase().indexOf(q) >= 0 || (p.description || '').toLowerCase().indexOf(q) >= 0;
  });

  return React.createElement('div', { className: 'projects-page' },
    React.createElement('div', { className: 'page-header' },
      React.createElement('h2', null, '我的项目'),
      React.createElement('button', { className: 'create-btn', onClick: function() { setShowCreate(true); } }, '+ 创建项目')
    ),
    React.createElement('div', { style: { display: 'flex', gap: 8, marginBottom: 16 } },
      React.createElement('input', {
        type: 'text', placeholder: '搜索项目...', value: searchText,
        onChange: function(e) { setSearchText(e.target.value); },
        style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, flex: 1, maxWidth: 320, boxSizing: 'border-box', background: 'var(--bg)', color: 'var(--text)' }
      }),
      React.createElement('select', {
        value: filterType,
        onChange: function(e) { setFilterType(e.target.value); },
        style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
      },
        React.createElement('option', { value: '' }, '全部类型'),
        React.createElement('option', { value: 'custom' }, '自定义'),
        React.createElement('option', { value: 'hardware' }, '硬件项目')
      )
    ),
    projects.length > 0 ? React.createElement('h3', { style: { fontSize: 14, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 } }, '项目列表 (' + filteredProjects.length + '/' + projects.length + ')') : null,
    filteredProjects.length > 0 ? React.createElement('div', { className: 'project-grid' },
        filteredProjects.map(function(p) {
            var taskCount = (p.task_count || {}).total || 0;
            var doneCount = (p.task_count || {}).completed || 0;
            var progress = taskCount > 0 ? Math.round(doneCount / taskCount * 100) : 0;
            return React.createElement('div', {
              key: p.id || p.project_id,
              className: 'project-card',
              onClick: function() { setSelectedProject(p); }
            },
              editingProjectNameId === (p.id || p.project_id)
                ? React.createElement('input', {
                    style: { fontSize: 15, fontWeight: 700, padding: '2px 6px', border: '1px solid var(--primary)', borderRadius: 4, width: '100%', boxSizing: 'border-box', background: 'var(--bg)', color: 'var(--text)', marginBottom: 6 },
                    value: editProjectNameValue,
                    onChange: function(e) { setEditProjectNameValue(e.target.value); },
                    onBlur: function() { editProjectName(p.id || p.project_id); },
                    onKeyDown: function(e) { if (e.key === 'Enter') { editProjectName(p.id || p.project_id); } if (e.key === 'Escape') { setEditingProjectNameId(null); } },
                    autoFocus: true,
                    onClick: function(e) { e.stopPropagation(); }
                  })
                : React.createElement('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
                    React.createElement('h3', { style: { margin: 0 } }, p.name || p.title || ''),
                    React.createElement('button', {
                      style: { background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, color: 'var(--text-muted)', padding: '2px 6px' },
                      onClick: function(e) { e.stopPropagation(); setEditProjectNameValue(p.name || p.title || ''); setEditingProjectNameId(p.id || p.project_id); },
                      title: '修改名称'
                    }, '✎')
                  ),
              React.createElement('div', { className: 'project-desc' }, p.description || '暂无描述'),
              React.createElement('div', { className: 'progress-bar' },
                React.createElement('div', { className: 'progress-bar-fill', style: { width: progress + '%' } })
              ),
              React.createElement('div', { className: 'project-meta' },
                '成员: ' + ((p.members && p.members.length) || 0) + ' · 进度: ' + progress + '% (' + doneCount + '/' + taskCount + ')'
              ),
              React.createElement('div', { className: 'pfc-actions', style: { display: 'flex', gap: 6, marginTop: 'auto', justifyContent: 'flex-end', paddingTop: 8 } },
                React.createElement('button', { className: 'pfc-action-btn', title: '上传文件', onClick: function(e) { e.stopPropagation(); handleCardUpload(p.id || p.project_id); } }, '上传'),
                React.createElement('button', { className: 'pfc-action-btn', title: '下载全部', onClick: function(e) { downloadProjectFiles(p.id || p.project_id, e); } }, '下载'),
                React.createElement('button', { className: 'pfc-action-btn', title: '生成报告', onClick: function(e) { e.stopPropagation(); handleCardReport(p.id || p.project_id); } }, '报告')
              )
            );
          })
        ) : null,
    // Hidden file input for card uploads
    React.createElement('input', { ref: cardFileInputRef, type: 'file', style: { display: 'none' }, onChange: doCardUpload }),
    showCreate ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setShowCreate(false); } },
      React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
        React.createElement('h3', null, '创建项目'),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, '项目名称'),
          React.createElement('input', { value: createForm.name, onChange: function(e) { setCreateForm(function(f) { return { ...f, name: e.target.value }; }); }, placeholder: '输入项目名称' })
        ),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, '项目描述'),
          React.createElement('textarea', { value: createForm.description, onChange: function(e) { setCreateForm(function(f) { return { ...f, description: e.target.value }; }); }, placeholder: '输入项目描述', rows: 3 })
        ),
        React.createElement('div', { className: 'modal-actions' },
          React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowCreate(false); } }, '取消'),
          React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: createProject, disabled: !createForm.name }, '创建')
        )
      )
    ) : null
  );
}

// =======================================================================
// SkillsPage
// =======================================================================
