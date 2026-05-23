function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [token, setToken] = useState('');
  const [currentPage, setCurrentPage] = useState('chat');

  // Restore session from localStorage on mount
  useEffect(function() {
    var savedToken = localStorage.getItem('token');
    var savedUser = localStorage.getItem('currentUser');
    if (savedToken && savedUser) {
      try {
        var parsed = JSON.parse(savedUser);
        setToken(savedToken);
        setCurrentUser(parsed);
      } catch (e) {}
    }
  }, []);

  // Auth header helper for fetch calls
  var authFetch = useCallback(function(url, options) {
    if (!options) options = {};
    var headers = { ...(options.headers || {}), 'Authorization': 'Bearer ' + token };
    return fetch(url, { ...options, headers: headers });
  }, [token]);

  // Login handler
  var handleLogin = function(token, user) {
    localStorage.setItem('token', token);
    localStorage.setItem('currentUser', JSON.stringify(user));
    setToken(token);
    setCurrentUser(user);
  };

  // Logout handler
  var handleLogout = function() {
    setCurrentUser(null);
    setToken('');
    localStorage.removeItem('token');
    localStorage.removeItem('currentUser');
  };

  if (!currentUser) {
    return React.createElement(LoginPage, { onLogin: handleLogin });
  }

  return React.createElement(MainLayout, {
    currentUser: currentUser,
    currentPage: currentPage,
    setCurrentPage: setCurrentPage,
    token: token,
    onLogout: handleLogout,
    authFetch: authFetch
  });
}

// ── Render ──
var root = ReactDOM.createRoot(document.getElementById('root'));
root.render(React.createElement(App));
