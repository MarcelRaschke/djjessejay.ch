// Booking-Formular: baut aus den Eingaben eine E-Mail (mailto:) an info@djjessejay.ch.
// Kein Netzwerkzugriff, keine Speicherung. Die Daten verlassen den Browser erst,
// wenn die Person die E-Mail in ihrem eigenen Programm abschickt.
// Ohne JavaScript bleibt das Formular verborgen und der direkte mailto-Link sichtbar.
(function () {
  'use strict';

  var TO = 'info@djjessejay.ch';
  // mailto-URLs über ~2000 Zeichen werden von manchen Mailprogrammen abgeschnitten.
  var MAX_URL = 1900;

  var form = document.getElementById('booking-form');
  if (!form) return;
  var statusEl = document.getElementById('booking-status');
  var copyBtn = document.getElementById('booking-copy');

  function val(name) {
    var el = form.elements[name];
    return el && typeof el.value === 'string' ? el.value.trim() : '';
  }

  function checked(name) {
    return Array.prototype.filter.call(form.querySelectorAll('input[name="' + name + '"]'), function (el) {
      return el.checked;
    }).map(function (el) { return el.value; });
  }

  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle('error', !!isError);
  }

  function formatDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return m ? m[3] + '.' + m[2] + '.' + m[1] : iso;
  }

  function validate() {
    var required = ['name', 'date', 'place', 'type', 'email'];
    for (var i = 0; i < required.length; i++) {
      var el = form.elements[required[i]];
      if (!el.checkValidity()) {
        el.focus();
        var label = form.querySelector('label[for="' + el.id + '"]');
        var name = label ? label.textContent.replace(/\*/g, '').trim() : required[i];
        setStatus('Bitte „' + name + '“ ausfüllen' + (el.type === 'email' && el.value ? ' (gültige E-Mail-Adresse)' : '') + '.', true);
        return false;
      }
    }
    return true;
  }

  function compose() {
    var date = formatDate(val('date'));
    var subject = 'Booking-Anfrage — DJ Jesse Jay — ' + date + ' — ' + val('place');
    var lines = [
      'Hallo Jesse,',
      '',
      'ich möchte dich gerne buchen.',
      '',
      'Name: ' + val('name'),
      'Veranstalter/Venue: ' + (val('org') || '–'),
      'Datum: ' + date,
      'Ort: ' + val('place'),
      'Art des Events: ' + val('type'),
      'Setdauer: ' + (val('duration') || 'noch offen'),
      'Musikalische Ausrichtung: ' + (checked('style').join(', ') || 'offen'),
      'Technik vor Ort: ' + (checked('tech').join(', ') || 'keine Angabe'),
      'Budget/Gage: ' + (val('budget') || 'keine Angabe'),
      'Antwort an: ' + val('email')
    ];
    var msg = val('message');
    if (msg) lines.push('', msg);
    lines.push('', 'Gesendet über das Booking-Formular von djjessejay.ch');
    return { subject: subject, body: lines.join('\n') };
  }

  function mailto(mail) {
    var enc = function (s) { return encodeURIComponent(s.replace(/\n/g, '\r\n')); };
    var url = 'mailto:' + TO + '?subject=' + enc(mail.subject) + '&body=' + enc(mail.body);
    var truncated = false;
    while (url.length > MAX_URL && mail.body.length > 200) {
      mail.body = mail.body.slice(0, Math.floor(mail.body.length * 0.9)) + '\n[gekürzt, bitte ergänzen]';
      url = 'mailto:' + TO + '?subject=' + enc(mail.subject) + '&body=' + enc(mail.body);
      truncated = true;
    }
    return { url: url, truncated: truncated };
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (!validate()) return;
    var result = mailto(compose());
    setStatus(result.truncated
      ? 'Die Nachricht war zu lang für einen E-Mail-Link und wurde gekürzt. Bitte im E-Mail-Programm ergänzen oder „Text kopieren“ nutzen.'
      : 'Dein E-Mail-Programm öffnet sich mit der fertigen Anfrage. Bitte dort prüfen und absenden.', result.truncated);
    window.location.href = result.url;
  });

  if (navigator.clipboard && window.isSecureContext) {
    copyBtn.addEventListener('click', function () {
      if (!validate()) return;
      var mail = compose();
      var text = 'An: ' + TO + '\nBetreff: ' + mail.subject + '\n\n' + mail.body;
      navigator.clipboard.writeText(text).then(function () {
        setStatus('Anfrage kopiert. Bitte in deinem Webmail an ' + TO + ' einfügen und senden.');
      }, function () {
        setStatus('Kopieren hat nicht geklappt. Bitte „E-Mail vorbereiten“ nutzen oder direkt an ' + TO + ' schreiben.', true);
      });
    });
  } else {
    copyBtn.hidden = true;
  }

  form.hidden = false;
})();
