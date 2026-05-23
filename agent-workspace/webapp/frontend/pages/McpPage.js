function McpPage({ authFetch, currentUser }) {
  var isAdmin = currentUser && currentUser.role_id === 'role-admin';
  if (isAdmin) {
    return React.createElement(McpAdminView, { authFetch: authFetch });
  }
  return React.createElement(McpEmployeeView, { authFetch: authFetch });
}

// =======================================================================
// WorkRecordsPage
// =======================================================================
