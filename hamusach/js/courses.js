// המוסך – רשימת הקורסים. כל שיעור חדש נרשם בקובץ משלו בתיקייה lessons/ דרך G.addLesson
window.G = {
  courses: [
    {id:'stats', name:'סטטיסטיקה', color:'#e0560c', drill:true},
    {id:'mech',  name:'מבוא להנדסת מכונות', color:'#4f6475', drill:true},
    {id:'design',name:'עיצוב הנדסי', color:'#00806f', drill:true},
    {id:'eng',   name:'אנגלית', color:'#b8175a', drill:false},
    {id:'ds',    name:'מבני נתונים', color:'#2f7d32', drill:true},
    {id:'acc',   name:'חשבונאות', color:'#9a7000', drill:true},
    {id:'elec',  name:'אלקטרוניקה', color:'#1760b8', drill:true}
  ],
  lessons: [],
  addLesson(l){ this.lessons.push(l); }
};
