/* Balar's Apparel - frontend script (products, cart, auth, contact, admin) */

var CART_KEY = 'balarCart';
var TOKEN_KEY = 'balarToken';
var USER_KEY = 'balarUser';

function getCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY)) || [];
  } catch (e) {
    return [];
  }
}

function saveCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
}

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch (e) {
    return null;
  }
}

function setAuth(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

function peso(n) {
  return '\u20B1' + Number(n || 0).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
}

async function apiRequest(url, options) {
  var opts = options || {};
  var headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
  var token = getToken();
  if (token) {
    headers.Authorization = 'Bearer ' + token;
  }
  var res = await fetch(url, Object.assign({}, opts, { headers: headers }));
  var data = await res.json().catch(function () { return {}; });
  if (!res.ok) {
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

function showMsg(el, text, isError) {
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  el.classList.remove('error', 'success');
  el.classList.add(isError ? 'error' : 'success');
}

/* ---------- Navigation Auth State ---------- */
function updateNavAuth() {
  var user = getUser();
  var token = getToken();
  var authLink = document.getElementById('auth-link');
  var nav = document.querySelector('header nav');

  if (!authLink || !nav) return;

  if (user && token) {
    if (user.role === 'admin' && !nav.querySelector('a[href="admin.html"]')) {
      var adminLink = document.createElement('a');
      adminLink.href = 'admin.html';
      adminLink.textContent = 'Admin';
      if (document.body.dataset.page === 'admin') {
        adminLink.setAttribute('aria-current', 'page');
      }
      nav.insertBefore(adminLink, authLink);
    }

    authLink.textContent = 'Logout (' + user.name + ')';
    authLink.href = '#logout';
    authLink.removeAttribute('aria-current');
    authLink.addEventListener('click', function (e) {
      e.preventDefault();
      clearAuth();
      window.location.href = 'index.html';
    });
  }
}

/* ---------- Product page ---------- */
function show(category, clicked) {
  var cards = document.querySelectorAll('.card');
  var shown = 0;

  for (var i = 0; i < cards.length; i++) {
    var match = category === 'all' || cards[i].dataset.category === category;
    cards[i].hidden = !match;
    if (match) { shown++; }
  }

  var empty = document.getElementById('empty');
  if (empty) { empty.hidden = shown !== 0; }

  var buttons = document.querySelectorAll('.options .btn');
  for (var j = 0; j < buttons.length; j++) {
    buttons[j].classList.remove('active');
  }
  clicked.classList.add('active');
}

function addToCart(button) {
  var card = button.closest('.card');
  var name = card.querySelector('h3').textContent;
  var price = parseFloat(card.querySelector('.price').textContent.replace(/[^0-9.]/g, ''));

  var cart = getCart();
  var found = false;
  for (var i = 0; i < cart.length; i++) {
    if (cart[i].name === name) {
      cart[i].qty++;
      found = true;
    }
  }
  if (!found) { cart.push({ name: name, price: price, qty: 1 }); }
  saveCart(cart);

  var old = button.textContent;
  button.textContent = 'Added!';
  setTimeout(function () { button.textContent = old; }, 900);
}

/* ---------- Cart page ---------- */
function changeQty(index, amount) {
  var cart = getCart();
  cart[index].qty += amount;
  if (cart[index].qty < 1) { cart.splice(index, 1); }
  saveCart(cart);
  renderCart();
}

function removeItem(index) {
  var cart = getCart();
  cart.splice(index, 1);
  saveCart(cart);
  renderCart();
}

function renderCart() {
  var body = document.getElementById('cart-body');
  if (!body) { return; }

  var cart = getCart();
  var subtotal = 0;
  var html = '';

  if (cart.length === 0) {
    html = '<tr><td colspan="5">Your cart is empty.</td></tr>';
  }

  for (var i = 0; i < cart.length; i++) {
    var total = cart[i].price * cart[i].qty;
    subtotal += total;
    html += '<tr>' +
      '<td>' + escapeHtml(cart[i].name) + '</td>' +
      '<td>' + peso(cart[i].price) + '</td>' +
      '<td><button type="button" onclick="changeQty(' + i + ', -1)">-</button> ' +
      cart[i].qty +
      ' <button type="button" onclick="changeQty(' + i + ', 1)">+</button></td>' +
      '<td>' + peso(total) + '</td>' +
      '<td><button type="button" onclick="removeItem(' + i + ')">Remove</button></td>' +
      '</tr>';
  }

  body.innerHTML = html;
  document.getElementById('subtotal').textContent = peso(subtotal);
  document.getElementById('total').textContent = peso(subtotal);
}

async function checkout() {
  var cart = getCart();
  if (cart.length === 0) {
    alert('Your cart is empty.');
    return;
  }

  var btn = document.querySelector('.checkout-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Placing Order...';
  }

  try {
    var data = await apiRequest('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ items: cart })
    });
    saveCart([]);
    renderCart();
    alert('Order #' + data.order.id + ' placed successfully! Thank you for shopping with Balar\'s Apparel.');
  } catch (err) {
    alert('Checkout failed: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Proceed to Checkout';
    }
  }
}

/* ---------- Login & Sign Up ---------- */
function initAuthForms() {
  var loginForm = document.getElementById('login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var msg = document.getElementById('auth-msg');
      var email = document.getElementById('email').value.trim();
      var password = document.getElementById('password').value;

      try {
        var data = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: email, password: password })
        });
        setAuth(data.token, data.user);
        window.location.href = data.user.role === 'admin' ? 'admin.html' : 'index.html';
      } catch (err) {
        showMsg(msg, err.message, true);
      }
    });
  }

  var signupForm = document.getElementById('signup-form');
  if (signupForm) {
    signupForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var msg = document.getElementById('auth-msg');
      var name = document.getElementById('name').value.trim();
      var email = document.getElementById('email').value.trim();
      var password = document.getElementById('password').value;
      var confirm = document.getElementById('confirm').value;

      if (password !== confirm) {
        showMsg(msg, 'Passwords do not match.', true);
        return;
      }

      try {
        var data = await apiRequest('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({ name: name, email: email, password: password })
        });
        setAuth(data.token, data.user);
        window.location.href = 'index.html';
      } catch (err) {
        showMsg(msg, err.message, true);
      }
    });
  }
}

/* ---------- Contact Form ---------- */
function initContactForm() {
  var contactForm = document.getElementById('contact-form');
  if (!contactForm) return;

  contactForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    var msg = document.getElementById('contact-msg');
    var name = document.getElementById('name').value.trim();
    var email = document.getElementById('email').value.trim();
    var message = document.getElementById('message').value.trim();

    try {
      await apiRequest('/api/messages', {
        method: 'POST',
        body: JSON.stringify({ name: name, email: email, message: message })
      });
      contactForm.reset();
      showMsg(msg, 'Message sent! We will get back to you soon.', false);
    } catch (err) {
      showMsg(msg, err.message, true);
    }
  });
}

/* ---------- Admin Dashboard ---------- */
async function loadAdminDashboard() {
  if (document.body.dataset.page !== 'admin') return;

  var user = getUser();
  if (!user || !getToken() || user.role !== 'admin') {
    window.location.href = 'login.html';
    return;
  }

  var adminName = document.getElementById('admin-name');
  if (adminName) {
    adminName.textContent = user.name + ' (' + user.email + ')';
  }

  try {
    var data = await apiRequest('/api/admin/dashboard');

    document.getElementById('stat-users').textContent = data.stats.users;
    document.getElementById('stat-orders').textContent = data.stats.orders;
    document.getElementById('stat-revenue').textContent = peso(data.stats.revenue);
    document.getElementById('stat-messages').textContent = data.stats.messages;

    var usersBody = document.getElementById('admin-users');
    usersBody.innerHTML = data.users.length === 0
      ? '<tr><td colspan="5">No users yet.</td></tr>'
      : data.users.map(function (u) {
          var delBtn = u.id === user.id
            ? ''
            : '<button type="button" class="btn-sm" onclick="adminDelete(\'users\', ' + u.id + ')">Delete</button>';
          return '<tr>' +
            '<td>' + escapeHtml(u.name) + '</td>' +
            '<td>' + escapeHtml(u.email) + '</td>' +
            '<td>' + escapeHtml(u.role) + '</td>' +
            '<td>' + escapeHtml(formatDate(u.created_at)) + '</td>' +
            '<td>' + delBtn + '</td>' +
            '</tr>';
        }).join('');

    var ordersBody = document.getElementById('admin-orders');
    ordersBody.innerHTML = data.orders.length === 0
      ? '<tr><td colspan="6">No orders yet.</td></tr>'
      : data.orders.map(function (o) {
          var itemsText = (Array.isArray(o.items) ? o.items : [])
            .map(function (it) { return it.qty + 'x ' + it.name; })
            .join(', ');
          return '<tr>' +
            '<td>#' + o.id + '</td>' +
            '<td>' + escapeHtml(o.customer_name) + (o.customer_email ? ' (' + escapeHtml(o.customer_email) + ')' : '') + '</td>' +
            '<td>' + escapeHtml(itemsText) + '</td>' +
            '<td>' + peso(o.total) + '</td>' +
            '<td>' + escapeHtml(formatDate(o.created_at)) + '</td>' +
            '<td><button type="button" class="btn-sm" onclick="adminDelete(\'orders\', ' + o.id + ')">Delete</button></td>' +
            '</tr>';
        }).join('');

    var messagesBody = document.getElementById('admin-messages');
    messagesBody.innerHTML = data.messages.length === 0
      ? '<tr><td colspan="5">No messages yet.</td></tr>'
      : data.messages.map(function (m) {
          return '<tr>' +
            '<td>' + escapeHtml(m.name) + '</td>' +
            '<td>' + escapeHtml(m.email) + '</td>' +
            '<td>' + escapeHtml(m.message) + '</td>' +
            '<td>' + escapeHtml(formatDate(m.created_at)) + '</td>' +
            '<td><button type="button" class="btn-sm" onclick="adminDelete(\'messages\', ' + m.id + ')">Delete</button></td>' +
            '</tr>';
        }).join('');
  } catch (err) {
    clearAuth();
    window.location.href = 'login.html';
  }
}

async function adminDelete(resource, id) {
  if (!confirm('Delete this item?')) return;
  try {
    await apiRequest('/api/admin/' + resource + '/' + id, { method: 'DELETE' });
    loadAdminDashboard();
  } catch (err) {
    alert('Delete failed: ' + err.message);
  }
}

/* ---------- Run on page load ---------- */
document.addEventListener('DOMContentLoaded', function () {
  updateNavAuth();

  var addButtons = document.querySelectorAll('.card .btn');
  for (var i = 0; i < addButtons.length; i++) {
    addButtons[i].addEventListener('click', function () { addToCart(this); });
  }

  renderCart();
  initAuthForms();
  initContactForm();
  loadAdminDashboard();
});
