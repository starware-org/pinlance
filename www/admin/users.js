const form = document.querySelector("#user-form");
const usersBody = document.querySelector("#users");
const statusMessage = document.querySelector("#status");
const refreshButton = document.querySelector("#refresh");

function showStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle("error", isError);
}

async function apiRequest(url, options) {
  const response = await fetch(url, options);
  if (response.status === 204) return null;

  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "O pedido falhou.");
  return result;
}

async function loadUsers() {
  refreshButton.disabled = true;
  try {
    const users = await apiRequest("/api/users");
    usersBody.replaceChildren();

    if (users.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.textContent = "Ainda não existem utilizadores.";
      row.append(cell);
      usersBody.append(row);
    } else {
      for (const user of users) {
        const row = document.createElement("tr");
        for (const value of [
          user.id,
          user.name,
          user.email,
          new Date(user.created_at).toLocaleString("pt-PT"),
        ]) {
          const cell = document.createElement("td");
          cell.textContent = value;
          row.append(cell);
        }

        const actions = document.createElement("td");
        const deleteButton = document.createElement("button");
        deleteButton.className = "delete";
        deleteButton.type = "button";
        deleteButton.textContent = "Apagar";
        deleteButton.setAttribute("aria-label", `Apagar ${user.name}`);
        deleteButton.addEventListener("click", () => deleteUser(user));
        actions.append(deleteButton);
        row.append(actions);
        usersBody.append(row);
      }
    }
    showStatus(`${users.length} utilizador(es) encontrado(s).`);
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    refreshButton.disabled = false;
  }
}

async function deleteUser(user) {
  if (!window.confirm(`Apagar o utilizador ${user.name}?`)) return;

  try {
    await apiRequest(`/api/users/${user.id}`, { method: "DELETE" });
    showStatus("Utilizador apagado.");
    await loadUsers();
  } catch (error) {
    showStatus(error.message, true);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;

  try {
    const values = new FormData(form);
    await apiRequest("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: values.get("name"),
        email: values.get("email"),
      }),
    });
    form.reset();
    showStatus("Utilizador criado.");
    await loadUsers();
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

refreshButton.addEventListener("click", loadUsers);
loadUsers();
