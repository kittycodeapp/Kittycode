const { commands, editor } = kittycode;

const two = (number) => String(number).padStart(2, '0');
// The clock of this computer, not UTC.
const date = (now) => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
const time = (now) => `${two(now.getHours())}:${two(now.getMinutes())}`;

module.exports.activate = () => {
  commands.registerCommand('scalelol.date-stamp.date', () =>
    editor.replaceSelection(date(new Date())),
  );
  commands.registerCommand('scalelol.date-stamp.dateTime', () => {
    const now = new Date();
    return editor.replaceSelection(`${date(now)} ${time(now)}`);
  });
};
