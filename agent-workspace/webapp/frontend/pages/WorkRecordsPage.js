function WorkRecordsPage({ authFetch }) {
  var [records, setRecords] = useState([]);
  var [loading, setLoading] = useState(true);
  var [showAdd, setShowAdd] = useState(false);
  var [newRecordText, setNewRecordText] = useState('');
  var [saving, setSaving] = useState(false);
  var [message, setMessage] = useState(null);
  var [searchText, setSearchText] = useState('');

  var loadRecords = useCallback(async function() {
    try {
      var res = await authFetch('/api/work-records');
      var data = await res.json();
      setRecords(data.work_records || data.records || []);
    } catch (e) {
      setRecords([]);
    }
    setLoading(false);
  }, [authFetch]);

  useEffect(function() { loadRecords(); }, [loadRecords]);

  var handleAdd = async function() {
    if (!newRecordText.trim()) return;
    setSaving(true);
    setMessage(null);
    try {
      var res = await authFetch('/api/work-records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ summary: newRecordText.trim() }),
      });
      if (res.ok) {
        setShowAdd(false);
        setNewRecordText('');
        setMessage({ type: 'success', text: '工作记录已添加' });
        loadRecords();
        setTimeout(function() { setMessage(null); }, 3000);
      } else {
        setMessage({ type: 'error', text: '添加失败' });
      }
    } catch (e) {
      setMessage({ type: 'error', text: '添加失败: ' + e.message });
    }
    setSaving(false);
  };

  var handleDelete = async function(recordId) {
    try {
      var res = await authFetch('/api/work-records/' + recordId, { method: 'DELETE' });
      if (res.ok) {
        setRecords(function(prev) { return prev.filter(function(r) { return (r.id || r.record_id) !== recordId; }); });
        setMessage({ type: 'success', text: '记录已删除' });
        setTimeout(function() { setMessage(null); }, 3000);
      }
    } catch (e) {}
  };

  if (loading) {
    return React.createElement('div', { style: { padding: 24, color: 'var(--text-secondary)' } }, '加载中...');
  }

  var filteredRecords = records.filter(function(r) {
    if (!searchText) return true;
    return (r.summary || '').toLowerCase().indexOf(searchText.toLowerCase()) >= 0;
  });

  return React.createElement('div', { className: 'workrecords-page' },
    React.createElement('div', { className: 'page-header' },
      React.createElement('div', null,
        React.createElement('h2', null, '工作记录'),
        React.createElement('p', { style: { fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 } }, '管理工作过程中的记录和日志')
      ),
      React.createElement('button', { className: 'create-btn', onClick: function() { setShowAdd(true); } }, '+ 添加记录')
    ),
    message ? React.createElement('div', {
      style: {
        padding: '8px 12px', borderRadius: 6, fontSize: 13, marginBottom: 12,
        background: message.type === 'success' ? '#f0fdf4' : '#fef2f2',
        color: message.type === 'success' ? '#16a34a' : '#dc2626',
        border: '1px solid ' + (message.type === 'success' ? '#bbf7d0' : '#fecaca')
      }
    }, message.text) : null,
    React.createElement('input', {
      type: 'text', placeholder: '搜索工作记录...', value: searchText,
      onChange: function(e) { setSearchText(e.target.value); },
      style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, width: 'auto', maxWidth: 320, boxSizing: 'border-box', marginBottom: 16, background: 'var(--bg)', color: 'var(--text)' }
    }),
    filteredRecords.length === 0
      ? React.createElement('div', { style: { padding: 40, textAlign: 'center', color: 'var(--text-muted)' } }, '暂无工作记录')
      : React.createElement('div', null,
          filteredRecords.map(function(r) {
            var rid = r.id || r.record_id;
            var recordType = r.record_type || 'manual';
            var createdAt = r.created_at ? new Date(r.created_at).toLocaleString() : '';
            return React.createElement('div', { key: rid, className: 'workrecord-item' },
              React.createElement('div', { className: 'record-info' },
                React.createElement('div', { className: 'record-summary' }, r.summary || ''),
                React.createElement('div', { className: 'record-meta' },
                  React.createElement('span', { className: 'record-type-badge ' + recordType },
                    recordType === 'auto' ? '自动' : '手动'
                  ),
                  React.createElement('span', null, createdAt)
                )
              ),
              React.createElement('button', {
                className: 'admin-btn admin-btn-danger',
                style: { padding: '4px 10px', fontSize: 12, flexShrink: 0, marginLeft: 12 },
                onClick: function() { handleDelete(rid); }
              }, '删除')
            );
          })
        ),
    showAdd ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setShowAdd(false); } },
      React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
        React.createElement('h3', null, '添加工作记录'),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, '记录内容'),
          React.createElement('textarea', {
            value: newRecordText,
            onChange: function(e) { setNewRecordText(e.target.value); },
            placeholder: '输入工作记录内容...',
            rows: 4,
            style: { fontFamily: 'inherit', resize: 'vertical' }
          })
        ),
        React.createElement('div', { className: 'modal-actions' },
          React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowAdd(false); } }, '取消'),
          React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: handleAdd, disabled: saving || !newRecordText.trim() },
            saving ? '保存中...' : '保存'
          )
        )
      )
    ) : null
  );
}

// ── SVG Icon Component ──
