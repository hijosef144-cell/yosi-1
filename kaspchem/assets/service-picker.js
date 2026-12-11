/*
 * Choosing several services after a result (1.1). Loaded by wizard.js only when public.multi_service_enabled is on and services can be referred automatically.
 * It only lists the services and collects the choice; the form, the consent wording and the sending stay in wizard.js. Nothing is ticked in advance.
 */
(function () {
  'use strict';
  var MAX = 6;

  // o: { offers, first: [topic ids shown first], firstTitle, quick, topicName(id), esc, shekel, onChange(selected), onContinue(selected) }
  function mount(host, o) {
    var esc = o.esc, chosen = [];
    var first = o.offers.filter(function (p) { return o.first.indexOf(p.topic) !== -1; });
    var rest = o.offers.filter(function (p) { return o.first.indexOf(p.topic) === -1; });
    first.sort(function (a, b) { return o.first.indexOf(a.topic) - o.first.indexOf(b.topic); });

    function row(p) {
      return '<label class="svc"><input type="checkbox" name="svm" value="' + esc(p.id) + '"><span class="svc-t"><b>' + esc(p.label) + '</b><small>נותן השירות: ' + esc(p.provider) +
        (o.topicName(p.topic) ? ' · ' + esc(o.topicName(p.topic)) : '') + '</small></span><span class="svc-p">' + (p.price != null ? esc(o.shekel(p.price)) : '') + '</span></label>';
    }
    function group(title, list) {
      return list.length ? '<fieldset class="svc-list"><legend class="svc-g">' + esc(title) + '</legend>' + list.map(row).join('') + '</fieldset>' : '';
    }
    var allPriced = o.offers.every(function (p) { return p.price != null; });
    host.innerHTML = '<section class="paths way-panel path-pro svc-multi" aria-labelledby="svm-h"><h2 id="svm-h">רוצים עזרה מנותן שירות מקצועי?</h2>' +
      (o.quick ? '<p class="svm-quick">הבדיקה המהירה רק מכוונת לתחומים. היא אינה קובעת זכאות, ואינה אומרת שאתם צריכים שירות.</p>' : '') +
      '<p>זו בחירה שלכם, והבדיקה אינה קובעת שאתם זקוקים לשירות מסוים. אפשר לסמן שירות אחד או כמה; לכל שירות בקשה נפרדת. ' +
      (allPriced ? 'המחיר ליד כל שירות הוא המחיר המוסכם, והתשלום ישירות לנותן השירות.' : 'המחיר נקבע מול נותן השירות, והתשלום ישירות אליו.') + '</p>' +
      group(o.firstTitle, first) + group(first.length ? 'שירותים בתחומים נוספים' : 'השירותים', rest) +
      '<button type="button" class="btn" id="svm-go" disabled>המשך לפרטים</button>' +
      '<p class="reassure">בחירת השירותים והשארת הפרטים אינן מחייבות בתשלום. רק אחרי שתאשרו, לכל נותן שירות שבחרתם יועברו: שם, טלפון, דוא״ל, השירות שבחרתם אצלו וכותרות הממצאים בתחום שלו.</p></section>';

    var boxes = [].slice.call(host.querySelectorAll('input[name=svm]')), go = host.querySelector('#svm-go');
    function offerOf(box) { return o.offers.filter(function (p) { return String(p.id) === box.value; })[0]; }
    function update() {
      chosen = boxes.filter(function (b) { return b.checked; }).map(offerOf);
      boxes.forEach(function (b) { b.disabled = !b.checked && chosen.length >= MAX; });
      go.disabled = !chosen.length;
      go.textContent = chosen.length > 1 ? 'המשך לפרטים (' + chosen.length + ' שירותים)' : 'המשך לפרטים';
      o.onChange(chosen);
    }
    boxes.forEach(function (box) {
      box.addEventListener('change', function () {
        if (box.checked) { // one price of a service at a time
          var p = offerOf(box);
          boxes.forEach(function (other) { if (other !== box && other.checked && offerOf(other).service_id === p.service_id) other.checked = false; });
        }
        update();
      });
    });
    go.addEventListener('click', function () { if (chosen.length) o.onContinue(chosen); });
  }

  window.KaspPicker = { mount: mount, MAX: MAX };
})();
