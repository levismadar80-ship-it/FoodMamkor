// הוסף למהמקור — options: which site the draft opens on (MEH-4049).
const radios = document.querySelectorAll('input[name="target"]');
chrome.storage.sync.get({ target: "production" }, ({ target }) => {
  radios.forEach((r) => { r.checked = r.value === target; });
});
radios.forEach((r) =>
  r.addEventListener("change", () => {
    chrome.storage.sync.set({ target: r.value }, () => {
      document.getElementById("saved").textContent = "נשמר";
    });
  }),
);
