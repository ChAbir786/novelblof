// script.js - Um Haawa Blogs (Sign-in optional; admin-only publish)

// ---------- Firebase config (use your config) ----------
const firebaseConfig = {
  apiKey: "AIzaSyDWppb-LYaU2Qk4SIN_8TFEeJMlBvmy7-8",
  authDomain: "login-6b587.firebaseapp.com",
  projectId: "login-6b587",
  // storageBucket/appId etc optional
};

if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
const provider = new firebase.auth.GoogleAuthProvider();

// ---------- Globals ----------
const ADMIN_EMAIL = "ummehawa464@gmail.com";
let currentUser = null;

// ---------- Init ----------
window.addEventListener("DOMContentLoaded", () => {
  // wire optional UI buttons if present
  document.getElementById("loginBtn")?.addEventListener("click", () => signIn());
  document.getElementById("logoutBtn")?.addEventListener("click", () => signOut());
  document.getElementById("uploadBtn")?.addEventListener("click", () => location.href = "upload.html");

  // publish form (if exists)
  const publishBtn = document.getElementById("publishBtn");
  if (publishBtn) publishBtn.addEventListener("click", () => publishBlog());

  // load blog list (home) or blog page (if blog.html)
  if (document.getElementById("dynamicBlogs")) loadBlogs();
  if (document.getElementById("article")) loadSingleBlog();

  // auth state
  auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
  auth.onAuthStateChanged(u => {
    currentUser = u;
    updateAuthUI();
  });
});

// ---------- Auth helpers ----------
function signIn() {
  auth.signInWithPopup(provider).catch(e => alert("Sign-in failed: " + e.message));
}
function signOut() {
  auth.signOut().catch(e => console.error(e));
}
function updateAuthUI() {
  // show/hide buttons if present
  const loginBtn = document.getElementById("loginBtn");
  const logoutBtn = document.getElementById("logoutBtn");
  if (loginBtn) loginBtn.style.display = currentUser ? "none" : "inline-block";
  if (logoutBtn) logoutBtn.style.display = currentUser ? "inline-block" : "none";

  // if on blog page, fill name input
  if (currentUser) {
    const nameInputs = document.querySelectorAll("[data-auto-name]");
    nameInputs.forEach(inp => {
      inp.value = currentUser.displayName || currentUser.email || "";
      inp.disabled = true;
    });
  } else {
    const nameInputs = document.querySelectorAll("[data-auto-name]");
    nameInputs.forEach(inp => { inp.value = ""; inp.disabled = false; });
  }
}

// ---------- PUBLISH (admin only) ----------
async function publishBlog() {
  // editor elements might differ; common ids: #title, #content
  const titleEl = document.getElementById("title");
  const contentEl = document.getElementById("content");
  const title = titleEl ? titleEl.value.trim() : (document.getElementById("blogTitle")?.value || "").trim();
  const content = contentEl ? contentEl.value.trim() : (document.getElementById("blogContent")?.value || "").trim();

  if (!title || !content) return alert("Title aur content dono bharain.");

  // require admin sign-in to publish
  if (!currentUser || currentUser.email !== ADMIN_EMAIL) {
    const ok = confirm("Sirf admin publish kar sakta hai. Sign in karna chahte ho?");
    if (!ok) return;
    await signIn();
    if (!currentUser || currentUser.email !== ADMIN_EMAIL) return alert("Sign-in kar ke admin account se login kro.");
  }

  try {
    const docRef = await db.collection("blogs").add({
      title,
      content,
      likes: 0,
      createdAtLocal: Date.now(),
      timestamp: firebase.firestore.FieldValue.serverTimestamp()
    });
    // redirect to new blog page if on upload
    if (location.pathname.includes("upload")) {
      location.href = `blog.html?id=${docRef.id}`;
    } else {
      alert("Published!");
    }
  } catch (e) {
    console.error("Publish error:", e);
    alert("Publish failed: " + e.message);
  }
}

// ---------- LOAD LIST (index/home) ----------
function loadBlogs() {
  const container = document.getElementById("dynamicBlogs");
  if (!container) return;

  // ensure createdAtLocal exists for older docs (one-time writer fallback)
  db.collection("blogs").get().then(snap => {
    snap.forEach(doc => {
      if (!doc.data().createdAtLocal) {
        db.collection("blogs").doc(doc.id).update({ createdAtLocal: Date.now() }).catch(() => { });
      }
    });
  }).finally(() => {
    db.collection("blogs").orderBy("createdAtLocal", "desc").onSnapshot(snapshot => {
      container.innerHTML = "";
      snapshot.forEach(doc => {
        const b = doc.data();
        const id = doc.id;

        const card = document.createElement("div");
        card.className = "card blog";
        card.innerHTML = `
          <div class="meta">${new Date(b.createdAtLocal || Date.now()).toLocaleDateString()}</div>
          <h3>${escapeHtml(b.title || "بلاگ")}</h3>
          <p>${escapeHtml((b.content||"").substring(0, 200))}...</p>
          <div style="display:flex;gap:8px;align-items:center;margin-top:8px">
            <button class="btn" data-id="${id}">مزید پڑھیں</button>
            <div style="margin-left:auto;color:var(--muted)">${(b.likes||0)} ❤️</div>
          </div>
        `;
        card.querySelector("button").onclick = () => location.href = `blog.html?id=${id}`;
        container.appendChild(card);
      });
    }, err => {
      console.error("Error loading blogs:", err);
      container.innerHTML = `<p class="center">Blogs load karte waqt error. Console dekho.</p>`;
    });
  });
}

// ---------- LOAD SINGLE BLOG PAGE ----------
function loadSingleBlog() {
  const articleEl = document.getElementById("article");
  if (!articleEl) return;
  const params = new URLSearchParams(location.search);
  const BLOG_ID = params.get("id");
  if (!BLOG_ID) { articleEl.innerText = "Invalid blog link"; return; }

  const blogRef = db.collection("blogs").doc(BLOG_ID);

  // blog content + likes live
  blogRef.onSnapshot(doc => {
    if (!doc.exists) { articleEl.innerText = "Blog not found"; return; }
    const d = doc.data();
    articleEl.innerHTML = `<div class="blog-article card"><h1>${escapeHtml(d.title)}</h1><div class="body">${escapeHtml(d.content)}</div></div>`;
    document.getElementById("likeCount")?.innerText = d.likes || 0;
  });

  // setup like UI
  setupLikeButton(BLOG_ID);

  // render comments & bind post action
  renderComments(BLOG_ID);
  const postBtn = document.getElementById("postComment");
  if (postBtn) {
    postBtn.onclick = () => addComment(BLOG_ID);
  }
  const clearBtn = document.getElementById("clearComment");
  if (clearBtn) clearBtn.onclick = () => { document.getElementById("commentText").value = ""; if (!currentUser) document.getElementById("commentName").value = ""; };
}

// ---------- LIKE logic (optional sign-in) ----------
function setupLikeButton(BLOG_ID) {
  const likeBtn = document.getElementById("likeBtn");
  if (!likeBtn) return;

  // reflect initial state (localStorage or uid)
  updateLikeButtonUI(BLOG_ID);

  likeBtn.onclick = async () => {
    try {
      if (currentUser) {
        // use UID to allow one-like-per-UID
        const uid = currentUser.uid;
        const likesDocRef = db.collection("likes").doc(BLOG_ID);
        await db.runTransaction(async t => {
          const likesDoc = await t.get(likesDocRef);
          let data = likesDoc.exists ? likesDoc.data() : { count: 0, users: [] };
          data.users = data.users || [];
          // if already liked -> unlike
          if (data.users.includes(uid)) {
            data.users = data.users.filter(u => u !== uid);
            data.count = Math.max(0, (data.count || 0) - 1);
          } else {
            data.users.push(uid);
            data.count = (data.count || 0) + 1;
          }
          t.set(likesDocRef, data);
          // also update blog doc's likes field from authoritative data.count
          t.update(db.collection("blogs").doc(BLOG_ID), { likes: data.count });
        });
      } else {
        // localStorage token-based like/unlike
        const key = "umhaawa_like_" + BLOG_ID;
        const liked = localStorage.getItem(key) === "1";
        await db.runTransaction(async t => {
          const blogRef = db.collection("blogs").doc(BLOG_ID);
          const b = await t.get(blogRef);
          const cur = (b.exists && b.data().likes) ? b.data().likes : 0;
          const newCount = liked ? Math.max(0, cur - 1) : cur + 1;
          t.update(blogRef, { likes: newCount });
        });
        if (liked) localStorage.removeItem(key); else localStorage.setItem(key, "1");
      }
      updateLikeButtonUI(BLOG_ID);
    } catch (e) {
      console.error("Like error:", e);
      alert("Like action failed: " + e.message);
    }
  };

  // listen changes and update label
  db.collection("blogs").doc(BLOG_ID).onSnapshot(doc => {
    const data = doc.data();
    if (data) {
      document.getElementById("likeCount")?.innerText = data.likes || 0;
    }
  });
}

async function updateLikeButtonUI(BLOG_ID) {
  const likeBtn = document.getElementById("likeBtn");
  if (!likeBtn) return;
  if (currentUser) {
    const doc = await db.collection("likes").doc(BLOG_ID).get();
    const users = (doc.exists && doc.data().users) ? doc.data().users : [];
    if (users.includes(currentUser.uid)) {
      likeBtn.classList.add("unlike-mode");
      likeBtn.innerText = "💔 Unlike";
    } else {
      likeBtn.classList.remove("unlike-mode");
      likeBtn.innerText = "❤️ Like";
    }
  } else {
    const key = "umhaawa_like_" + BLOG_ID;
    const liked = localStorage.getItem(key) === "1";
    likeBtn.innerText = liked ? "💔 Unlike" : "❤️ Like";
  }
}

// ---------- COMMENTS (optional sign-in) ----------
function renderComments(BLOG_ID) {
  // use subcollection: blogs/{id}/comments
  const commentsRef = db.collection("blogs").doc(BLOG_ID).collection("comments");
  commentsRef.orderBy("timestamp", "asc").onSnapshot(snapshot => {
    const list = document.getElementById("commentList");
    if (!list) return;
    list.innerHTML = "";
    snapshot.forEach(doc => {
      const c = doc.data();
      const id = doc.id;
      const div = document.createElement("div");
      div.className = "comment";
      const who = escapeHtml(c.name || "Guest");
      const when = c.createdAtLocal ? new Date(c.createdAtLocal).toLocaleString() : "";
      div.innerHTML = `<div class="who">${who} <span class="meta">${when}</span></div>
                       <div class="text">${escapeHtml(c.text)}</div>`;

      // If admin signed-in, add delete button
      if (currentUser && currentUser.email === ADMIN_EMAIL) {
        const del = document.createElement("button");
        del.className = "btn";
        del.style.marginTop = "8px";
        del.textContent = "Delete";
        del.onclick = async () => {
          if (!confirm("Delete this comment?")) return;
          try {
            await commentsRef.doc(id).delete();
          } catch (e) { alert("Delete failed: " + e.message); }
        };
        div.appendChild(del);
      }
      list.appendChild(div);

      // render replies if any
      if (c.replies && Array.isArray(c.replies)) {
        c.replies.forEach((r, idx) => {
          const rdiv = document.createElement("div");
          rdiv.className = "reply";
          rdiv.innerHTML = `<div class="who">${escapeHtml(r.name||"Guest")} ${r.isAuthor?'<span class="author-tag">Author</span>':''}</div>
                            <div class="text">${escapeHtml(r.text)}</div>`;
          // admin can delete reply (by rewriting replies array)
          if (currentUser && currentUser.email === ADMIN_EMAIL) {
            const delR = document.createElement("button");
            delR.className = "btn";
            delR.style.marginTop = "6px";
            delR.textContent = "Delete Reply";
            delR.onclick = async () => {
              if (!confirm("Delete this reply?")) return;
              try {
                const docSnap = await commentsRef.doc(id).get();
                if (!docSnap.exists) return;
                const arr = docSnap.data().replies || [];
                arr.splice(idx, 1);
                await commentsRef.doc(id).update({ replies: arr });
              } catch (e) { alert("Delete reply failed: " + e.message); }
            };
            rdiv.appendChild(delR);
          }
          list.appendChild(rdiv);
        });
      }
    });
  });
}

async function addComment(BLOG_ID) {
  // prefer an input field id="commentName" on blog page
  let nameInput = document.getElementById("commentName");
  let name = nameInput ? nameInput.value.trim() : "";

  if (currentUser) {
    name = currentUser.displayName || currentUser.email || name || "Author";
  }
  if (!name) {
    name = prompt("Apna naam likho:");
    if (!name) return alert("Naam zaroori hai");
  }

  const textEl = document.getElementById("commentText") || document.getElementById("commentInput");
  const text = textEl ? textEl.value.trim() : "";
  if (!text) return alert("Comment likho pehle.");

  const commentsRef = db.collection("blogs").doc(BLOG_ID).collection("comments");
  try {
    await commentsRef.add({
      name,
      text,
      userId: currentUser ? currentUser.uid : null,
      isAuthor: currentUser ? (currentUser.email === ADMIN_EMAIL) : false,
      replies: [],
      timestamp: firebase.firestore.FieldValue.serverTimestamp(),
      createdAtLocal: Date.now()
    });
    if (textEl) textEl.value = "";
    if (nameInput && !currentUser) nameInput.value = "";
  } catch (e) {
    console.error("Comment add error:", e);
    alert("Comment add karne mein error: " + e.message);
  }
}

// ---------- Utility ----------
function escapeHtml(s) {
  if (!s) return "";
  return s.replace(/[&<>"']/g, t => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[t]));
}
